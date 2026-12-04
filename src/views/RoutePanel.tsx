// What a route is doing, live: the agent's words as they stream, every tool
// call as a row with its state, and the approve/deny stop when the agent
// wants to do something dangerous. Plus a box to talk to it directly.
//
// Reading order is the order a person needs it in: what you asked → what it
// needs from you (if anything) → what it said → how it got there (folded).
import { useState } from "react";
import { Button, Card, Chip, Field } from "../ui";
import type { RoutePermission, RouteSession, RouteTool } from "../routes";

export function RoutePanel({
  s,
  onSend,
  onPermission,
  onCancel,
  onClose,
}: {
  s: RouteSession;
  onSend: (text: string) => void;
  onPermission: (rpcId: unknown, optionId: string) => void;
  onCancel: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const working = s.status === "working" || s.status === "connecting";
  return (
    <Card className="flex min-w-0 flex-col gap-3 border-ink/40">
      <div className="flex items-center gap-2">
        <span
          className={`inline-block h-2.5 w-2.5 rounded-full ${
            working ? "pulse bg-ink" : s.status === "closed" ? "bg-olive/40" : "bg-thyme"
          }`}
        />
        <span className="min-w-0 truncate text-[13px] font-medium">{s.label}</span>
        <Chip tone={s.permission ? "alert" : s.status === "working" ? "accent" : "outline"}>
          {s.permission ? "needs your OK" : s.status}
        </Chip>
        {s.status === "working" && (
          <Button tone="ghost" size="sm" onClick={onCancel}>
            stop
          </Button>
        )}
        <Button tone="ghost" size="sm" className="ml-auto" onClick={onClose}>
          close
        </Button>
      </div>

      {s.lastPrompt && (
        <div className="border-s-2 border-line ps-3">
          <span className="eyebrow text-olive">you asked</span>
          <p dir="auto" className="arabic text-start text-[13px] text-ink/80 [overflow-wrap:anywhere]">
            {s.lastPrompt}
          </p>
        </div>
      )}

      {s.permission && (
        <Approval
          label={s.label}
          p={s.permission}
          onAnswer={(optionId) => onPermission(s.permission!.rpcId, optionId)}
        />
      )}

      {s.expired && (
        <p className="rounded-md bg-ink/5 px-2.5 py-1.5 text-[12px] text-olive">
          {s.label} stopped waiting for your OK to {readPermission(s.expired).action}{" "}
          and went on without it.
        </p>
      )}

      {s.text && (
        <p
          dir="auto"
          className="arabic selectable whitespace-pre-wrap text-start text-[14px] leading-relaxed [overflow-wrap:anywhere]"
        >
          {s.text}
        </p>
      )}
      {s.error && <p className="text-[12px] text-alert">{s.error}</p>}

      <Steps tools={Object.values(s.tools)} live={s.status === "working"} />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim() || s.status !== "ready") return;
          onSend(text.trim());
          setText("");
        }}
        className="flex gap-2"
      >
        <Field
          dir="auto"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`ask ${s.label} something, or give it a task`}
          className="arabic flex-1"
        />
        <Button tone="primary" size="sm" type="submit" disabled={s.status !== "ready"}>
          send
        </Button>
      </form>
    </Card>
  );
}

// ── steps ──────────────────────────────────────────────────────────────────
// While the agent works, the last few steps stay in view; once it is done
// they fold into one line you can open.

function Steps({ tools, live }: { tools: RouteTool[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  if (tools.length === 0) return null;
  const failed = tools.filter((t) => t.status === "failed").length;
  const shown = open ? tools : live ? tools.slice(-3) : [];
  const hidden = tools.length - shown.length;
  return (
    <div className="flex flex-col gap-1">
      {(hidden > 0 || open) && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-1.5 self-start text-[12px] text-olive hover:text-ink"
        >
          <span className={`inline-block transition-transform ${open ? "rotate-90" : ""}`}>›</span>
          {open
            ? "hide steps"
            : live
              ? `${hidden} earlier step${hidden === 1 ? "" : "s"}`
              : `${tools.length} step${tools.length === 1 ? "" : "s"}`}
          {failed > 0 && <span className="text-alert">· {failed} failed</span>}
        </button>
      )}
      {shown.map((t) => (
        <StepRow key={t.id} t={t} />
      ))}
    </div>
  );
}

function StepRow({ t }: { t: RouteTool }) {
  // "terminal: curl …" → tool name quiet, the thing it did in mono
  const i = t.title.indexOf(": ");
  const tool = i > 0 && i < 24 ? t.title.slice(0, i) : "";
  const what = tool ? t.title.slice(i + 2) : t.title;
  return (
    <div className="flex items-center gap-2 rounded-md bg-ink/5 px-2 py-1 text-[12px]">
      <span className="w-3 shrink-0 text-center">
        {t.status === "completed" ? (
          <span className="text-olive">✓</span>
        ) : t.status === "failed" ? (
          <span className="text-alert">✕</span>
        ) : (
          <span className="pulse inline-block h-1.5 w-1.5 rounded-full bg-ink" />
        )}
      </span>
      {(tool || t.kind) && <span className="shrink-0 text-olive">{tool || t.kind}</span>}
      <span dir="auto" title={t.title} className="min-w-0 flex-1 truncate text-start font-mono text-[11px]">
        {what}
      </span>
    </div>
  );
}

// ── approval ───────────────────────────────────────────────────────────────
// The agent's own scanner writes for engineers ("[HIGH] Inline base64
// decode-execute: …"). Say it in plain words, show what would really run
// (decoded when it is hidden), and put the safe answers first.

function Approval({
  label,
  p,
  onAnswer,
}: {
  label: string;
  p: RoutePermission;
  onAnswer: (optionId: string) => void;
}) {
  const a = readPermission(p);
  const primary = [
    p.options.find((o) => o.kind === "allow_once"),
    p.options.find((o) => o.kind === "reject_once"),
  ].filter(Boolean) as RoutePermission["options"];
  const rest = p.options.filter((o) => !primary.includes(o));
  const risky = a.level === "high" || a.level === "critical";

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-alert/50 bg-alert/8 p-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[14px] font-medium">
          {label} wants to {a.action}
        </span>
        {a.level && (
          <Chip tone={risky ? "alert" : "outline"} className="uppercase">
            {a.level} risk
          </Chip>
        )}
      </div>

      {a.reasons.length > 0 && (
        <ul className="flex flex-col gap-1 text-[13px] leading-snug">
          {a.reasons.map((r) => (
            <li key={r} className="flex gap-2">
              <span className="text-alert">•</span>
              <span>{r}</span>
            </li>
          ))}
        </ul>
      )}

      {a.decoded && (
        <Code label="what it would actually run (decoded)">{a.decoded}</Code>
      )}
      {a.command ? (
        a.decoded ? (
          <details className="text-[12px] text-olive">
            <summary className="cursor-pointer select-none hover:text-ink">raw command</summary>
            <div className="mt-1.5">
              <Code>{a.command}</Code>
            </div>
          </details>
        ) : (
          <Code label="command">{a.command}</Code>
        )
      ) : (
        p.detail && <Code>{p.detail}</Code>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {primary.map((o) => (
          <Button
            key={o.optionId}
            size="sm"
            tone={o.kind.startsWith("allow") ? "accent" : "primary"}
            onClick={() => onAnswer(o.optionId)}
          >
            {o.name}
          </Button>
        ))}
        {rest.length > 0 && <span className="mx-1 h-4 w-px bg-line" />}
        {rest.map((o) => (
          <Button
            key={o.optionId}
            size="sm"
            tone={o.kind.startsWith("allow") && !risky ? "quiet" : "ghost"}
            onClick={() => onAnswer(o.optionId)}
          >
            {o.name}
          </Button>
        ))}
      </div>
    </div>
  );
}

function Code({ label, children }: { label?: string; children: string }) {
  return (
    <div className="flex flex-col gap-1">
      {label && <span className="eyebrow text-olive">{label}</span>}
      <pre className="selectable max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-white p-2 font-mono text-[11px] leading-relaxed">
        {children}
      </pre>
    </div>
  );
}

// ── reading the permission ─────────────────────────────────────────────────

type Reading = {
  action: string;
  level: string | null;
  reasons: string[];
  command: string | null;
  decoded: string | null;
};

// the scanner's finding names → what they mean for the person deciding
const PLAIN: [RegExp, string][] = [
  [/base64 decode-execute/i, "It hides code in scrambled text, then unscrambles and runs it, so you can't read it at a glance."],
  [/script execution via -e\/-c/i, "It runs a script typed straight into the command, not a saved file."],
  [/pipe.*(sh|bash)|curl.*\|/i, "It downloads something and runs it straight away."],
  [/rm -rf|recursive delete/i, "It deletes files and folders, and that can't be undone."],
  [/sudo|privilege/i, "It asks for admin rights on the machine."],
  [/network|exfil/i, "It sends data out to the internet."],
];

export function readPermission(p: RoutePermission): Reading {
  let raw: Record<string, unknown> | null = null;
  try {
    const v = JSON.parse(p.detail);
    if (v && typeof v === "object") raw = v;
  } catch {
    /* detail was plain text */
  }
  const command = typeof raw?.command === "string" ? raw.command : null;
  const desc = typeof raw?.description === "string" ? raw.description : p.title;

  let level: string | null = null;
  let reasons: string[] = [];
  const scan = desc.match(/security scan\s*[—–-]\s*\[(\w+)\]\s*([\s\S]*)/i);
  if (scan) {
    level = scan[1].toLowerCase();
    reasons = scan[2]
      .split(/;\s*/)
      .map((part) => {
        const i = part.indexOf(":");
        const name = (i > 0 ? part.slice(0, i) : part).trim();
        const hit = PLAIN.find(([re]) => re.test(part));
        if (hit) return hit[1];
        // keep the scanner's own words, minus any command it pasted after them
        const why = i > 0 ? part.slice(i + 1).split(/:\s/)[0].trim() : "";
        return why ? `${name}: ${why}` : name;
      })
      .filter(Boolean);
    reasons = [...new Set(reasons)];
  }

  const program = command?.trim().split(/\s+/)[0]?.replace(/^.*\//, "");
  const action = command
    ? `run a ${program} command`
    : scan
      ? "run something the safety check flagged"
      : p.title.length > 80
        ? `${p.title.slice(0, 80)}…`
        : p.title;

  return { action, level, reasons, command, decoded: command ? decodeHidden(command) : null };
}

/** find a long base64 run in a command and show what it says, when it is text */
function decodeHidden(cmd: string): string | null {
  const runs = cmd.match(/[A-Za-z0-9+/]{40,}={0,2}/g);
  if (!runs) return null;
  const out: string[] = [];
  for (const run of runs.sort((a, b) => b.length - a.length)) {
    try {
      const bin = atob(run.padEnd(Math.ceil(run.length / 4) * 4, "="));
      const text = new TextDecoder("utf-8", { fatal: true }).decode(
        Uint8Array.from(bin, (c) => c.charCodeAt(0)),
      );
      const printable = text.replace(/[^\x20-\x7e\n\t -￿]/g, "").length;
      if (printable / text.length > 0.95) out.push(text.trim());
    } catch {
      /* not base64 text */
    }
  }
  return out.length ? out.join("\n\n") : null;
}
