// Get from BHEL on `/po/ingest-bhel` (SPEC-19 §2), as four steps in order: log in, type the captcha and the OTP, choose
// orders or receipts, then watch the job and see its result. Only the current step is open; it is derived from the
// login and the run, not stored. The job closes the BHEL session when it ends (D-0379), so getting more starts at the
// login again. One job runs at a time (INV-98). The panel keeps its height, so a step change moves nothing (C8).
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api } from "../../../lib/api.ts";
import { isActive, type Job, jobQuery } from "../../../lib/jobs.ts";
import { PageHeader, useToast } from "../../common/index.ts";
import { ChooseStep } from "./ChooseStep.tsx";
import { CodeStep } from "./CodeStep.tsx";
import { LoginStep } from "./LoginStep.tsx";
import { ResultStep } from "./ResultStep.tsx";
import { SavedPages } from "./SavedPages.tsx";
import { DEFAULT_CONFIG, type Kind, type PipelineConfig, type ScrapeBody, scrapeBody } from "./scrape.ts";
import { type StepId, StepList, STEPS } from "./StepList.tsx";
import { type Login, useBhelLogin } from "./useBhelLogin.ts";

interface Run {
  readonly kind: Kind;
  readonly jobId: string;
}

function stepOf(login: Login, run: Run | null): StepId {
  if (run !== null) return "result";
  if (login.step === "ready") return "choose";
  return login.step === "idle" || login.step === "failed" ? "login" : "codes";
}

/** The open step's title; the last one says how the job stands. */
function titleOf(step: StepId, run: Run | null, job: Job | undefined): string {
  if (run === null) return STEPS.find(({ id }) => id === step)?.title ?? "";
  switch (job?.status) {
    case "done":
      return "Finished";
    case "cancelled":
      return "Stopped";
    case "failed":
      return "Could not finish";
    default:
      return run.kind === "PO" ? "Getting orders from BHEL" : "Getting store receipts from BHEL";
  }
}

export function BhelSyncScreen() {
  const { toast } = useToast();
  const [kind, setKind] = useState<Kind>("PO");
  const [configs, setConfigs] = useState<Record<Kind, PipelineConfig>>({ PO: DEFAULT_CONFIG, SRV: DEFAULT_CONFIG });
  const [run, setRun] = useState<Run | null>(null);
  const { login, submitting, start: openBhel, submit, close } = useBhelLogin();
  const job = useQuery({ ...jobQuery(run?.jobId ?? ""), enabled: run !== null }).data?.job;

  const start = useMutation({
    mutationFn: (body: ScrapeBody) => api.request("jobs.start", { body }),
    onSuccess: (started, body) => setRun({ kind: body.type === "po.scrape" ? "PO" : "SRV", jobId: started.id }),
  });

  /** Back to the login, with this one closed. */
  function startOver(): void {
    close();
    start.reset();
    setRun(null);
  }

  function openStep() {
    if (run !== null) {
      const running = job === undefined || isActive(job);
      return <ResultStep kind={run.kind} jobId={run.jobId} running={running} onAgain={startOver} />;
    }
    switch (login.step) {
      case "ready": {
        const request = scrapeBody(kind, login.sessionId, configs[kind]);
        return (
          <ChooseStep
            kind={kind}
            config={configs[kind]}
            configError={"error" in request ? request.error : null}
            startError={start.error?.message ?? null}
            starting={start.isPending}
            onKind={setKind}
            onChange={(config) => setConfigs((all) => ({ ...all, [kind]: config }))}
            onStart={() => "body" in request && start.mutate(request.body)}
            onLogout={() => {
              startOver();
              toast("Logged out of BHEL", "", "info");
            }}
          />
        );
      }
      case "idle":
      case "failed":
        return <LoginStep failure={login.step === "failed" ? login.message : null} onLogin={openBhel} />;
      default:
        return <CodeStep login={login} submitting={submitting} onSubmit={submit} onCancel={close} />;
    }
  }

  const step = stepOf(login, run);
  return (
    <div className="flex flex-col gap-4 [overflow-anchor:none]">
      <PageHeader
        title="Get from BHEL"
        subtitle="Bring your orders and store receipts in from the BHEL website."
        backTo="/po"
      />
      <div className="grid gap-4 rounded-md border border-border bg-surface p-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <StepList current={step} />
        <section aria-labelledby="bhel-step" className="min-h-[27rem] border-border lg:border-l lg:pl-6">
          <h2 id="bhel-step" className="mb-4 role-section-title">
            {titleOf(step, run, job)}
          </h2>
          {openStep()}
        </section>
      </div>
      <SavedPages />
    </div>
  );
}
