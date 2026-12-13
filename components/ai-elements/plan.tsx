"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import { RouteIcon } from "lucide-react"

interface PlanContextValue {
  isStreaming: boolean
}

const PlanContext = React.createContext<PlanContextValue>({
  isStreaming: false,
})

export function usePlanContext() {
  return React.useContext(PlanContext)
}

interface PlanProps
  extends Omit<React.ComponentProps<typeof TraceCollapsible>, "className"> {
  className?: string
  isStreaming?: boolean
}

function Plan({
  className,
  isStreaming = false,
  children,
  ...props
}: PlanProps) {
  return (
    <PlanContext.Provider value={{ isStreaming }}>
      <Trace className={className}>
        <TraceCollapsible {...props}>{children}</TraceCollapsible>
      </Trace>
    </PlanContext.Provider>
  )
}

function PlanHeader({
  className,
  children,
  action,
  ...props
}: React.ComponentProps<"div"> & { action?: React.ReactNode }) {
  return (
    <div
      data-slot="plan-header"
      className={cn("flex items-center justify-between gap-2 min-w-0", className)}
      {...props}
    >
      <TraceCollapsibleTrigger className="min-w-0 flex-1">
        {children}
      </TraceCollapsibleTrigger>
      {action}
    </div>
  )
}

function PlanTrigger({
  className,
  children,
  icon,
}: {
  className?: string
  children: React.ReactNode
  icon?: React.ReactNode
}) {
  const { isStreaming } = usePlanContext()
  return (
    <TraceLine status={isStreaming ? "running" : undefined} className={className}>
      <TraceIcon>{icon ?? <RouteIcon />}</TraceIcon>
      {children}
    </TraceLine>
  )
}

function PlanTitle({
  className,
  ...props
}: React.ComponentProps<typeof TraceTitle>) {
  return <TraceTitle className={cn("font-medium text-foreground/90", className)} {...props} />
}

function PlanDescription({
  className,
  ...props
}: React.ComponentProps<typeof TraceDescription>) {
  return <TraceDescription className={cn("text-xs", className)} {...props} />
}

function PlanContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof TraceCollapsibleContent>) {
  return (
    <TraceCollapsibleContent keepMounted className={className} {...props}>
      <Trace className="gap-1.5">{children}</Trace>
    </TraceCollapsibleContent>
  )
}

function PlanAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="plan-action"
      className={cn("flex shrink-0 items-center gap-1", className)}
      {...props}
    />
  )
}

function PlanFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="plan-footer"
      className={cn("mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Plan,
  PlanHeader,
  PlanTrigger,
  PlanTitle,
  PlanDescription,
  PlanContent,
  PlanAction,
  PlanFooter,
}
