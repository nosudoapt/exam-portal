import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({
  className,
  children,
  showClose = true,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  showClose?: boolean;
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#141726]/45 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out" />
      <DialogPrimitive.Content
        className={cn(
          "fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2",
          "rounded-2xl border border-[#E7E5DE] bg-white p-6 shadow-2xl",
          "max-h-[90vh] overflow-y-auto",
          "focus:outline-none",
          className
        )}
        {...props}
      >
        {children}
        {showClose && (
          <DialogPrimitive.Close
            aria-label="Close dialog"
            className="absolute right-4 top-4 rounded-lg p-1.5 text-[#676D82] hover:bg-[#F3F2EC] hover:text-[#141726] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B52A8]"
          >
            <X className="h-4 w-4" />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function SheetContent({
  className,
  children,
  side = "right",
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  side?: "right" | "bottom" | "left";
}) {
  const sideClasses = {
    right:
      "fixed inset-y-0 right-0 z-50 h-full w-full max-w-2xl border-l border-[#E7E5DE] bg-white shadow-2xl overflow-y-auto",
    left:
      "fixed inset-y-0 left-0 z-50 h-full w-[280px] max-w-[85vw] border-r border-[#E7E5DE] bg-white shadow-2xl overflow-y-auto",
    bottom:
      "fixed inset-x-0 bottom-0 z-50 max-h-[82vh] w-full rounded-t-2xl border-t border-[#E7E5DE] bg-white shadow-2xl overflow-y-auto",
  };
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#141726]/45 backdrop-blur-[2px]" />
      <DialogPrimitive.Content
        className={cn(sideClasses[side], "focus:outline-none", className)}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export const DialogTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold text-[#141726]", className)}
    {...props}
  />
));
DialogTitle.displayName = "DialogTitle";

export const DialogDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-[#4E5468] mt-1", className)}
    {...props}
  />
));
DialogDescription.displayName = "DialogDescription";
