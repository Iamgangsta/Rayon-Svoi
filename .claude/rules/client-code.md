---
paths:
  - "client/src/**/*.ts"
  - "client/src/**/*.tsx"
---

# Client rules
- Keep the client compatible with the existing React + TypeScript + Vite setup.
- Treat all client state and payloads as untrusted; the server is authoritative for identity, resources, construction, timers, and progression.
- Do not put secrets in Vite environment variables; every `VITE_*` value is public.
- Preserve responsive mobile behavior and the approved visual anchor. Do not replace art with emoji, generic placeholders, or an unrelated design.
- Keep UI components focused and avoid adding dependencies without approval.
- Add meaningful tests where test infrastructure exists; at minimum ensure TypeScript/Vite build remains valid.
