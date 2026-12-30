import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cn } from "@/lib/utils";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger" | "success";
  size?: "sm" | "md" | "lg" | "icon";
  asChild?: boolean;
}

const variantClasses: Record<NonNullable<ButtonProps["variant"]>, string> = {
  primary:
    "bg-[#1E2A5A] text-white hover:bg-[#162048] active:scale-[0.99] shadow-[0_1px_2px_rgba(20,23,38,0.18)] border border-transparent",
  secondary:
    "bg-[#F3F2EC] text-[#141726] hover:bg-[#EAE8DF] border border-[#E7E5DE]",
  outline:
    "bg-white text-[#141726] hover:bg-[#FAFAF7] border border-[#D4D1C7] shadow-[0_1px_2px_rgba(20,23,38,0.03)]",
  ghost:
    "bg-transparent text-[#4E5468] hover:bg-[#F3F2EC] hover:text-[#141726] border border-transparent",
  danger:
    "bg-[#B92B37] text-white hover:bg-[#9C222D] active:scale-[0.99] shadow-[0_1px_2px_rgba(185,43,55,0.2)] border border-transparent",
  success:
    "bg-[#0F7A52] text-white hover:bg-[#0B6342] active:scale-[0.99] shadow-[0_1px_2px_rgba(15,122,82,0.2)] border border-transparent",
};

const sizeClasses: Record<NonNullable<ButtonProps["size"]>, string> = {
  sm: "h-9 px-3.5 text-xs font-medium rounded-lg gap-1.5",
  md: "h-10 px-4 text-sm font-medium rounded-xl gap-2",
  lg: "h-12 px-5 text-sm font-semibold rounded-xl gap-2",
  icon: "h-9 w-9 p-0 rounded-lg",
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(
          "inline-flex items-center justify-center whitespace-nowrap transition-all duration-150 cursor-pointer select-none",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B52A8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAFAF7]",
          "disabled:pointer-events-none disabled:opacity-50",
          variantClasses[variant],
          sizeClasses[size],
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";
