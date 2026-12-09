import { SEED_HUNT_STEPS } from "@/lib/seed";
import { createJob, ensureSeeded, updateJob, type JobLogEntry } from "@/lib/store";

export const dynamic = "force-dynamic";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Server-Sent Events progress stream for an async hunt run.
 * Emits `step` frames as each pipeline phase completes, then `done`.
 */
export async function GET(req: Request, ctx: { params: Promise<{ patentId: string }> }) {
  const { patentId } = await ctx.params;
  await ensureSeeded();

  const encoder = new TextEncoder();
  const log: JobLogEntry[] = [];

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const job = await createJob(decodeURIComponent(patentId));
      const send = (event: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
        );
      };

      send("open", { jobId: job.id, patentId: job.patentId, startedAt: new Date().toISOString() });

      try {
        for (let i = 0; i < SEED_HUNT_STEPS.length; i++) {
          if (req.signal.aborted) break;
          const step = SEED_HUNT_STEPS[i];
          const entry: JobLogEntry = {
            t: new Date().toISOString(),
            m: `[${step.phase}] ${step.message}`,
            level: step.level,
          };
          log.push(entry);
          send("step", {
            ...entry,
            index: i + 1,
            total: SEED_HUNT_STEPS.length,
            progress: Math.round(((i + 1) / SEED_HUNT_STEPS.length) * 100),
            phase: step.phase,
          });
          await updateJob(job.id, {
            status: i === SEED_HUNT_STEPS.length - 1 ? "COMPLETE" : "RUNNING",
            progress: Math.round(((i + 1) / SEED_HUNT_STEPS.length) * 100),
            phase: step.phase,
            log: [...log],
          });
          await sleep(170);
        }

        if (!req.signal.aborted) {
          send("done", {
            jobId: job.id,
            status: "COMPLETE",
            progress: 100,
            logLength: log.length,
            finishedAt: new Date().toISOString(),
          });
        }
      } catch (err) {
        send("error", { message: err instanceof Error ? err.message : "stream failed" });
      } finally {
        controller.close();
      }
    },
    cancel() {
      /* client disconnected */
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
