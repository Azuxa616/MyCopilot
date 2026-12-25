# @my-copilot/shared — Source

## OVERVIEW
Shared TypeScript types, constants, and minimal pure helpers (e.g. `matchVisionCatalog`) used by `apps/web` and `apps/server`; no side effects or third-party imports.

## STRUCTURE
```
src/
├── index.ts        # Barrel export — re-exports all modules
├── api.ts          # ApiResponse<T> wrapper, ApiStatusCode constants
├── session.ts      # Message, Session, AttachmentMeta, MessageRole/Status
├── attachment.ts   # Asset metadata and multimodal content-part types
├── provider.ts     # LLM provider config types
├── capability.ts   # Model capability types, vision catalog rules, and matchVisionCatalog helper
├── agent.ts        # Agent definition types
├── skill.ts        # Skill manifest types
├── tool.ts         # Tool/function-calling types
├── mcp.ts          # MCP server connection types
├── stream-event.ts # LLM streaming events, including reasoning deltas
├── job.ts          # Background job status and mutation contracts
├── context.ts      # Context budgets, strategies, token and memory types
├── debug.ts        # Debug build, environment and store snapshot types
├── run.ts          # Run lifecycle, LoopGuardConfig/defaults and RunContext
├── question-card.ts # ask_user question/answer types and limits
├── plugin.ts       # Plugin manifest, lifecycle, permissions and budget defaults
├── visual.ts       # Inline visual asset limits and render/read tool contracts
├── auth.ts         # Auth role and current-user response types
└── __tests__/      # Vitest specs — one per source module
```

## WHERE TO LOOK
| Adding a shared type | Add to the matching module, then it auto-flows through `index.ts` |
| New domain (no matching file) | Create a new `foo.ts`, add `export * from './foo.js'` to `index.ts` |
| API envelope shape | `api.ts` — `ApiResponse<T>` + `ApiStatusCode` |
| Chat data model | `session.ts` — `Message`, `Session`, attachment metadata |
| Test for a module | `__tests__/<module>.test.ts`, mirrors source filename |

## CONVENTIONS
- **Flat module layout** — one file per domain, no `types/` or `utils/` subdirectories
- **Barrel re-exports use `.js` extensions** (`export * from './foo.js'`) — required by `verbatimModuleSyntax` + ESM emit
- **Types, constants, and pure helpers only** — no side effects, I/O, or third-party imports
- **Build**: plain `tsc`, outputs `dist/` with `.d.ts` declarations
- **Tests**: Vitest in Node environment, co-located in `__tests__/`
- Consumer packages import via `@my-copilot/shared`, never reach into internal files
