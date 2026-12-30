import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = "text", ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      "flex h-11 w-full rounded-xl border border-[#D4D1C7] bg-white px-3.5 py-2 text-sm text-[#141726] placeholder:text-[#868B9E]",
      "transition-colors duration-150",
      "hover:border-[#B6B2A6]",
      "focus-visible:outline-none focus-visible:border-[#1E2A5A] focus-visible:ring-2 focus-visible:ring-[#3B52A8]/20",
      "disabled:cursor-not-allowed disabled:bg-[#F3F2EC] disabled:opacity-70",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "flex min-h-[110px] w-full rounded-xl border border-[#D4D1C7] bg-white px-3.5 py-2.5 text-sm text-[#141726] placeholder:text-[#868B9E]",
      "transition-colors duration-150 resize-y",
      "hover:border-[#B6B2A6]",
      "focus-visible:outline-none focus-visible:border-[#1E2A5A] focus-visible:ring-2 focus-visible:ring-[#3B52A8]/20",
      "disabled:cursor-not-allowed disabled:bg-[#F3F2EC] disabled:opacity-70",
      className
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";

export const FieldLabel = React.forwardRef<
  HTMLLabelElement,
  React.LabelHTMLAttributes<HTMLLabelElement>
>(({ className, ...props }, ref) => (
  <label
    ref={ref}
    className={cn("block text-sm font-medium text-[#141726] mb-1.5", className)}
    {...props}
  />
));
FieldLabel.displayName = "FieldLabel";
