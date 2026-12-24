"use client"

import * as React from "react"
import {
  AlertCircleIcon,
  BrainIcon,
  CheckCircle2Icon,
  CircleIcon,
  FileCode2Icon,
  GlobeIcon,
  PaletteIcon,
  RouteIcon,
  SearchIcon,
  ShieldCheckIcon,
  WrenchIcon,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { ZephyreAuroraOrb } from "@/components/OrbitalRingLoader"
import { Badge } from "@/components/ui/badge"
import { TraceDescription, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace"
import {
  Plan,
  PlanContent,
  PlanDescription,
  PlanHeader,
  PlanTitle,
  PlanTrigger,
} from "@/components/ai-elements/plan"
import {
  ChainOfThought,
  ChainOfThoughtContent,
  ChainOfThoughtHeader,
  ChainOfThoughtSearchResult,
  ChainOfThoughtSearchResults,
  ChainOfThoughtStep,
} from "@/components/ai-elements/chain-of-thought"
import type { AgentEventKind, AgentProcessData, StatusStep } from "@/types/workspace"

function getStepIcon(kind: AgentEventKind | undefined, isRunning: boolean) {
  if (isRunning) {
    return <ZephyreAuroraOrb size={13} />
  }
  switch (kind) {
    case "design":
      return <PaletteIcon className="text-z-accent-text" />
    case "search":
      return <SearchIcon className="text-z-accent-text" />
    case "read_url":
      return <GlobeIcon className="text-z-muted" />
    case "thought":
      return <BrainIcon className="text-z-muted" />
    case "file":
      return <FileCode2Icon className="text-z-good" />
    case "repair":
      return <WrenchIcon className="text-z-bad" />
    case "verify":
      return <ShieldCheckIcon className="text-z-good" />
    default:
      return <CheckCircle2Icon className="text-z-muted" />
  }
}

function getHostnameLabel(rawUrl: string, fallbackTitle?: string): string {
  if (fallbackTitle && fallbackTitle.trim()) return fallbackTitle.trim()
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "")
  } catch {
    return rawUrl
  }
}

function formatDurationLabel(ms?: number): string | null {
  if (typeof ms !== "number" || ms <= 0) return null
  if (ms < 1000) return `${Math.round(ms)}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

interface AgentProcessCardProps {
  processData: AgentProcessData
  isStreaming?: boolean
  className?: string
}

export function AgentProcessCard({
  processData,
  isStreaming = false,
  className,
}: AgentProcessCardProps) {
  const [planOpen, setPlanOpen] = React.useState<boolean | undefined>(undefined)
  const [cotOpen, setCotOpen] = React.useState<boolean | undefined>(undefined)

  const plan = processData.plan
  const steps = processData.steps ?? []
  const hasPlan = Boolean(plan && plan.steps.length > 0)
  const hasStepsOrReasoning =
    steps.length > 0 ||
    Boolean(processData.reasoningText?.trim()) ||
    Boolean(processData.filesTouched?.length) ||
    Boolean(processData.sources?.length)

  if (!hasPlan && !hasStepsOrReasoning) {
    return null
  }

  const durationText = formatDurationLabel(processData.durationMs)
  const stepCountText = `${steps.length} step${steps.length === 1 ? "" : "s"}`

  const runningHeaderTitle =
    processData.mode === "fix"
      ? "Diagnosing & repairing"
      : processData.mode === "improve"
        ? "Reasoning & editing"
        : processData.mode === "followup"
          ? "Thinking & updating"
          : "Thinking & building"

  const completedHeaderTitle = durationText
    ? `Thought for ${durationText}`
    : processData.mode === "fix"
      ? "Diagnosed & repaired"
      : processData.mode === "improve"
        ? "Refined workspace"
        : "Built application"

  const resolvedPlanOpen = planOpen ?? isStreaming
  const resolvedCotOpen = cotOpen ?? isStreaming

  // Identify whether reasoningText was already mirrored inside a thought step detail
  const hasThoughtDetailStep = steps.some(
    (s) => s.kind === "thought" && Boolean(s.meta?.detail?.trim())
  )

  return (
    <div
      data-slot="agent-process-card"
      className={cn(
        "flex flex-col gap-2.5 rounded-xl border border-z-line bg-z-surface px-3 py-2.5 text-xs transition-colors hover:border-z-ink/30",
        className
      )}
    >
      {/* 1. Structured Plan Block (shadcn Plan + Trace) */}
      {hasPlan && plan ? (
        <Plan
          open={resolvedPlanOpen}
          onOpenChange={setPlanOpen}
          isStreaming={isStreaming}
        >
          <PlanHeader>
            <PlanTrigger
              icon={
                isStreaming ? (
                  <ZephyreAuroraOrb size={13} />
                ) : (
                  <RouteIcon className="text-z-accent-text" />
                )
              }
            >
              <PlanTitle className="text-[12.5px]">{plan.title}</PlanTitle>
              {plan.description ? (
                <PlanDescription className="text-[11px]">
                  {plan.description}
                </PlanDescription>
              ) : null}
            </PlanTrigger>
          </PlanHeader>
          <PlanContent>
            {plan.steps.map((planStep) => {
              const stepStatus =
                planStep.status === "running"
                  ? "running"
                  : planStep.status === "pending"
                    ? "pending"
                    : planStep.status === "error"
                      ? "error"
                      : undefined
              return (
                <TraceLine
                  key={planStep.id}
                  status={stepStatus}
                  className="text-[12px]"
                >
                  <TraceIcon>
                    {planStep.status === "running" ? (
                      <ZephyreAuroraOrb size={12} />
                    ) : planStep.status === "error" ? (
                      <AlertCircleIcon className="text-destructive" />
                    ) : planStep.status === "pending" ? (
                      <CircleIcon className="text-z-muted" />
                    ) : (
                      <CheckCircle2Icon className="text-z-good" />
                    )}
                  </TraceIcon>
                  <TraceTitle
                    className={cn(
                      planStep.status === "done"
                        ? "text-z-ink"
                        : planStep.status === "running"
                          ? "text-z-ink"
                          : "text-z-muted"
                    )}
                  >
                    {planStep.title}
                  </TraceTitle>
                </TraceLine>
              )
            })}
          </PlanContent>
        </Plan>
      ) : null}

      {/* 2. Expandable Chain of Thought & Tool Trace */}
      {hasStepsOrReasoning ? (
        <ChainOfThought open={resolvedCotOpen} onOpenChange={setCotOpen}>
          <ChainOfThoughtHeader
            status={isStreaming ? "running" : undefined}
            icon={
              isStreaming ? (
                <ZephyreAuroraOrb size={13} />
              ) : (
                <BrainIcon className="text-z-muted" />
              )
            }
            description={
              <span className="inline-flex items-center gap-1.5 text-[11px]">
                <span>{stepCountText}</span>
                {!isStreaming && processData.filesTouched?.length ? (
                  <span>
                    · {processData.filesTouched.length} file
                    {processData.filesTouched.length === 1 ? "" : "s"}
                  </span>
                ) : null}
              </span>
            }
          >
            <span className="text-[12.5px] font-medium">
              {isStreaming ? runningHeaderTitle : completedHeaderTitle}
            </span>
          </ChainOfThoughtHeader>

          <ChainOfThoughtContent>
            {steps.map((step: StatusStep, idx: number) => {
              const isRunningStep = isStreaming && step.status === "running"
              const hasDetailBody = Boolean(
                step.meta?.detail?.trim() ||
                  step.meta?.design ||
                  step.meta?.queries?.length ||
                  step.meta?.sources?.length
              )

              return (
                <ChainOfThoughtStep
                  key={`${step.label}-${idx}`}
                  icon={getStepIcon(step.kind, isRunningStep)}
                  label={step.label}
                  description={
                    step.kind === "file" && step.meta?.lineCount ? (
                      <span className="font-mono text-[10.5px]">
                        {step.meta.lineCount}L
                      </span>
                    ) : undefined
                  }
                  status={isRunningStep ? "active" : "complete"}
                  defaultDetailOpen={
                    Boolean(step.meta?.design || step.meta?.sources?.length) ||
                    undefined
                  }
                >
                  {hasDetailBody ? (
                    <div className="space-y-2 py-0.5">
                      {step.meta?.design ? (
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-z-ink">
                          <span className="inline-flex items-center gap-1">
                            {step.meta.design.palette.map((hex, pIdx) => (
                              <span
                                key={pIdx}
                                className="h-2.5 w-2.5 rounded-full border border-z-line"
                                style={{ backgroundColor: hex }}
                                title={hex}
                              />
                            ))}
                          </span>
                          <span>{step.meta.design.fonts.join(" + ")}</span>
                          <Badge
                            variant="outline"
                            className="h-4 border-z-line px-1.5 text-[10px] capitalize text-z-ink"
                          >
                            {step.meta.design.themeMode}
                          </Badge>
                        </div>
                      ) : null}

                      {((step.meta?.queries?.length ?? 0) > 0 ||
                        (step.meta?.sources?.length ?? 0) > 0) && (
                        <ChainOfThoughtSearchResults>
                          {step.meta?.queries?.map((q, qIdx) => (
                            <ChainOfThoughtSearchResult key={`q-${qIdx}`}>
                              Search: {q}
                            </ChainOfThoughtSearchResult>
                          ))}
                          {step.meta?.sources?.slice(0, 6).map((src, sIdx) => (
                            <ChainOfThoughtSearchResult
                              key={`s-${sIdx}`}
                              href={src.url}
                              title={src.url}
                            >
                              {getHostnameLabel(src.url, src.title)}
                            </ChainOfThoughtSearchResult>
                          ))}
                        </ChainOfThoughtSearchResults>
                      )}

                      {step.meta?.detail?.trim() ? (
                        <div
                          className={cn(
                            "max-h-40 overflow-y-auto rounded-lg border border-z-line bg-z-surface px-2.5 py-2 text-[11.5px] leading-[1.6] text-z-ink whitespace-pre-wrap wrap-break-word",
                            "[scrollbar-width:thin] [scrollbar-color:var(--z-line)_transparent]"
                          )}
                        >
                          {step.meta.detail.trim()}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </ChainOfThoughtStep>
              )
            })}

            {/* Fallback consolidated Gemini Reasoning step if reasoningText wasn't attached to a step */}
            {!hasThoughtDetailStep && processData.reasoningText?.trim() ? (
              <ChainOfThoughtStep
                icon={<BrainIcon className="text-z-muted" />}
                label="Gemini thinking process"
                status={isStreaming ? "active" : "complete"}
                defaultDetailOpen={isStreaming}
              >
                <div
                  className={cn(
                    "max-h-48 overflow-y-auto rounded-lg border border-z-line bg-z-surface px-2.5 py-2 text-[11.5px] leading-[1.6] text-z-ink whitespace-pre-wrap wrap-break-word",
                    "[scrollbar-width:thin] [scrollbar-color:var(--z-line)_transparent]"
                  )}
                >
                  {processData.reasoningText.trim()}
                </div>
              </ChainOfThoughtStep>
            ) : null}

            {/* Summary badges of touched files once completed */}
            {!isStreaming && processData.filesTouched && processData.filesTouched.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1 pt-1">
                {processData.filesTouched.slice(0, 10).map((f) => (
                  <Badge
                    key={f.path}
                    variant="secondary"
                    className="h-5 rounded-md bg-z-sunken px-1.5 font-mono text-[10.5px] text-z-ink"
                  >
                    {f.path.replace(/^\//, "")}
                    {f.lineCount ? ` (${f.lineCount}L)` : ""}
                  </Badge>
                ))}
              </div>
            ) : null}

            {/* Model & token telemetry */}
            {!isStreaming &&
            (processData.modelUsed || typeof processData.thoughtsTokenCount === "number") ? (
              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10.5px] text-z-muted">
                {processData.modelUsed ? (
                  <TraceDescription className="font-mono text-[10.5px]">
                    {processData.modelUsed}
                  </TraceDescription>
                ) : null}
                {typeof processData.thoughtsTokenCount === "number" ? (
                  <TraceDescription className="text-[10.5px]">
                    · {processData.thoughtsTokenCount} thought tokens
                  </TraceDescription>
                ) : null}
                {typeof processData.outputTokenCount === "number" ? (
                  <TraceDescription className="text-[10.5px]">
                    · {processData.outputTokenCount} output tokens
                  </TraceDescription>
                ) : null}
              </div>
            ) : null}
          </ChainOfThoughtContent>
        </ChainOfThought>
      ) : null}
    </div>
  )
}
