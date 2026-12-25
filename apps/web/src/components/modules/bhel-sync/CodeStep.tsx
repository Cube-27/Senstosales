// Step 2 of getting pages from BHEL (SPEC-19 §2): the website opens, then asks for the captcha, then for the OTP. Each
// code field is uncontrolled and keyed by its captcha, so a new code starts empty without an effect. The space above
// the buttons is fixed, so they stay where they are (C8).
import type { FormEvent } from "react";

import { Loading } from "../../../lib/icons.ts";
import { Button, FormField, Input } from "../../common/index.ts";
import type { Login } from "./useBhelLogin.ts";

type CodeLogin = Extract<Login, { step: "connecting" | "captcha" | "otp" }>;

export interface CodeStepProps {
  readonly login: CodeLogin;
  readonly submitting: boolean;
  onSubmit(code: string): void;
  onCancel(): void;
}

const FORM_ID = "bhel-code";

const WORDS = {
  captcha: { label: "Code in the picture", autoComplete: "off", button: "Send code" },
  otp: { label: "OTP from your email", autoComplete: "one-time-code", button: "Finish login" },
} as const;

/** The typed code, trimmed; an empty one is not sent. */
function submitted(event: FormEvent<HTMLFormElement>, send: (code: string) => void): void {
  event.preventDefault();
  const value = new FormData(event.currentTarget).get("code");
  const code = typeof value === "string" ? value.trim() : "";
  if (code !== "") send(code);
}

interface CodeFormProps {
  readonly login: Exclude<CodeLogin, { step: "connecting" }>;
  onSubmit(code: string): void;
}

function CodeForm({ login, onSubmit }: Readonly<CodeFormProps>) {
  const { label, autoComplete } = WORDS[login.step];
  return (
    <form id={FORM_ID} className="flex flex-col gap-4" onSubmit={(e) => submitted(e, onSubmit)}>
      <div className="flex h-24 items-center justify-center rounded-md bg-surface-sunken p-2">
        {login.step === "captcha" ? (
          <img src={`data:image/png;base64,${login.captchaPng}`} alt="Code from BHEL" className="max-h-20 w-auto" />
        ) : (
          <p className="text-center role-body-text">BHEL sent a code (OTP) to your email. Type it below.</p>
        )}
      </div>
      <FormField label={label}>
        <Input name="code" autoComplete={autoComplete} autoFocus />
      </FormField>
      <p role="alert" className="min-h-10 role-body-text-sm text-error">
        {login.message}
      </p>
    </form>
  );
}

export function CodeStep({ login, submitting, onSubmit, onCancel }: Readonly<CodeStepProps>) {
  return (
    <div className="flex max-w-md flex-col">
      <div className="h-64">
        {login.step === "connecting" ? (
          <output className="flex h-24 items-center justify-center gap-3 rounded-md bg-surface-sunken p-2">
            <Loading className="size-5 animate-spin text-primary" aria-hidden />
            <span className="role-body-text">Opening the BHEL website. Wait a moment…</span>
          </output>
        ) : (
          <CodeForm key={login.step === "captcha" ? login.captchaPng : "otp"} login={login} onSubmit={onSubmit} />
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        {login.step !== "connecting" && (
          <Button type="submit" form={FORM_ID} loading={submitting}>
            {WORDS[login.step].button}
          </Button>
        )}
      </div>
    </div>
  );
}
