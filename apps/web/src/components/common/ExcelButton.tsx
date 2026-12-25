import { cn } from "../../lib/cn.ts";
import { Button, type ButtonProps } from "../ui/button.tsx";

/**
 * An Excel download, in Excel's green. Outlined beside a page's main button; `variant="default"` fills it where the
 * download is the main button.
 */
export function ExcelButton({ className, variant = "outline", ...props }: ButtonProps) {
  return (
    <Button
      variant={variant}
      size="sm"
      className={cn(
        "border-excel hover:border-excel-hover",
        variant === "default" && "bg-excel text-white hover:bg-excel-hover",
        className,
      )}
      {...props}
    />
  );
}
