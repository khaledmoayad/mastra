---
'@mastra/core': patch
'@mastra/observability': patch
'@mastra/playground-ui': patch
---

Processor spans no longer record the full conversation on every phase, which is what made default traces tens of megabytes per run.

A run with a dozen processors opens hundreds of processor spans, and each one carried the whole message list as `input`. Processor span inputs now record a bounded `messageSummary` instead: `count`, `roles`, `latest`, and when the phase records them, `systemCount` and `latestSystem`. The conversation itself is still recorded once, on the model step or agent run the processor spans sit under. Trace previews read from the summary, so the newest turn is still visible on the processor span. Anything that reads `span.input.messages` from a processor span should read `span.input.messageSummary` instead.

`MastraPlatformExporter` also stops retrying batches the collector rejects with a non-transient 4xx. A rejected body, such as an oversized batch answered with 413, cannot land by being sent again, so retrying it only repeated the upload.

The trace viewer shows the same summary as a collapsed Conversation field on a processor span, instead of an empty payload.
