"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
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
import { BrainIcon, ExternalLinkIcon } from "lucide-react"

function ChainOfThought({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof TraceCollapsible>, "className"> & {
  className?: string
}) {
  return (
    <Trace className={className}>
      <TraceCollapsible {...props}>{children}</TraceCollapsible>
    </Trace>
  )
}

function ChainOfThoughtHeader({
  className,
  status,
  icon,
  description,
  children,
  ...props
}: React.ComponentProps<typeof TraceCollapsibleTrigger> & {
  status?: "running" | "error" | "pending"
  icon?: React.ReactNode
  description?: React.ReactNode
}) {
  return (
    <TraceCollapsibleTrigger className={className} {...props}>
      <TraceLine status={status}>
        <TraceIcon>{icon ?? <BrainIcon />}</TraceIcon>
        <TraceTitle className={cn(status === "running" ? "text-foreground" : "text-foreground/85")}>
          {children}
        </TraceTitle>
        {description ? <TraceDescription className="text-xs">{description}</TraceDescription> : null}
      </TraceLine>
    </TraceCollapsibleTrigger>
  )
}

function ChainOfThoughtContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof TraceCollapsibleContent>) {
  return (
    <TraceCollapsibleContent keepMounted className={className} {...props}>
      <Trace className="gap-2">{children}</Trace>
    </TraceCollapsibleContent>
  )
}

interface ChainOfThoughtStepProps {
  icon?: React.ReactNode
  label: React.ReactNode
  description?: React.ReactNode
  status?: "active" | "pending" | "complete" | "error"
  className?: string
  children?: React.ReactNode
  defaultDetailOpen?: boolean
}

function ChainOfThoughtStep({
  icon,
  label,
  description,
  status = "complete",
  className,
  children,
  defaultDetailOpen,
}: ChainOfThoughtStepProps) {
  const mappedStatus =
    status === "active"
      ? "running"
      : status === "pending"
        ? "pending"
        : status === "error"
          ? "error"
          : undefined

  const [detailOpen, setDetailOpen] = React.useState<boolean | undefined>(defaultDetailOpen)

  if (!children) {
    return (
      <TraceLine status={mappedStatus} className={cn("text-xs", className)}>
        {icon ? <TraceIcon>{icon}</TraceIcon> : null}
        <TraceTitle>{label}</TraceTitle>
        {description ? <TraceDescription className="text-[11px]">{description}</TraceDescription> : null}
      </TraceLine>
    )
  }

  return (
    <TraceCollapsible
      open={detailOpen ?? (status === "active")}
      onOpenChange={setDetailOpen}
      className={className}
    >
      <TraceCollapsibleTrigger>
        <TraceLine status={mappedStatus} className="text-xs">
          {icon ? <TraceIcon>{icon}</TraceIcon> : null}
          <TraceTitle>{label}</TraceTitle>
          {description ? <TraceDescription className="text-[11px]">{description}</TraceDescription> : null}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="text-xs text-muted-foreground/90">
        {children}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

function ChainOfThoughtSearchResults({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chain-of-thought-search-results"
      className={cn("flex flex-wrap items-center gap-1.5 pt-1", className)}
      {...props}
    >
      {children}
    </div>
  )
}

function ChainOfThoughtSearchResult({
  className,
  href,
  children,
  ...props
}: React.ComponentProps<typeof Badge> & { href?: string }) {
  const badge = (
    <Badge
      variant="secondary"
      className={cn(
        "max-w-52 gap-1 truncate rounded-md px-2 py-0.5 text-[11px] font-normal text-foreground/85 hover:bg-secondary/80",
        className
      )}
      {...props}
    >
      <span className="truncate">{children}</span>
      {href ? <ExternalLinkIcon className="size-2.5 shrink-0 opacity-60" /> : null}
    </Badge>
  )

  if (!href) return badge
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex">
      {badge}
    </a>
  )
}

export {
  ChainOfThought,
  ChainOfThoughtHeader,
  ChainOfThoughtContent,
  ChainOfThoughtStep,
  ChainOfThoughtSearchResults,
  ChainOfThoughtSearchResult,
}
