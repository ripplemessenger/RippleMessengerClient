# Protocol Shared Package Migration Guide

This document explains how to migrate the Client, App, and Server from their individually maintained protocol definitions onto the unified `@ripplemessenger/protocol` package.

## Migration status (2026-11-13)

**✅ Migration complete on all three ends**, using the "thin re-export shim" approach:

| Project | File | Status |
| --- | --- | --- |
| Server | `msg_const.js` | ✅ re-exports from `@ripplemessenger/protocol` |
| Server | `msg_schema.js` | ✅ re-exports from `@ripplemessenger/protocol/schema` |
| Server | `msg_validator.js` | ✅ re-exports `MsgValidate` from `@ripplemessenger/protocol/validator` |
| Client | `src/lib/MessengerConst.js` | ✅ re-exports from `@ripplemessenger/protocol` |
| Client | `src/lib/MessageSchema.js` | ✅ re-exports from `@ripplemessenger/protocol/schema` |
| Client | `src/lib/MessageSchemaVerifier.js` | ✅ imports schemas from `@ripplemessenger/protocol/schema` |
| App | `src/lib/MessengerConst.js` | ✅ re-exports from `@ripplemessenger/protocol` |
| App | `src/lib/MessageSchema.js` | ✅ re-exports from `@ripplemessenger/protocol/schema` |
| App | `src/lib/MessageSchemaVerifier.js` | ✅ imports schemas from `@ripplemessenger/protocol/schema` |

**Approach**: the old files are kept as thin re-exports, so every caller (`messenger.*.js`, `MessageGenerator.js`, and 20+ other files) needed zero changes. The single source of truth is `packages/protocol/` — changing the protocol only means changing the shared package.

**Dependency style**: `file:../packages/protocol` (local symbolic link, during development)

**Verification:**
- `packages/protocol/scripts/schema-parity.mjs` — 43/43 passing
- `packages/protocol/scripts/parity-test.mjs` — 100/100 passing
- `node -e "import(...)"` on all three ends — all succeed

## Pre-migration preparation

### 1. Schema files — ✅ done

`packages/protocol/src/schema.js` contains **36 schema exports**, **byte-identical** to the Server's
`msg_schema.js` (1049 lines, the most complete copy) — not "roughly aligned".

How it's verified (can be re-run at any time):

```bash
cd packages/protocol
npm run test:schema      # deep-compares 35 schemas + 8 constant tables → 43/43 passing
```

Dispatch table entry counts:

| Table | Entries |
| --- | --- |
| `ActionSchemas` | 14 |
| `ObjectSchemas` | 14 |
| `MessageObjectSchemas` | 3 |

> The only "extra" export is `BulletinListItemSchema`. The Server inlines the list-item shape inside
> `ReplyBulletinListSchema` / `TagBulletinListSchema` / `RandomBulletinListSchema`; the shared package
> promotes it to a named export for reuse. **Not new semantics** — the deep comparison confirms it is
> identical once expanded.

**Source file locations (for reference only — do not copy from these files again):**
- Server: `RippleMessengerServer/msg_schema.js` (1049 lines)
- Client: `RippleMessengerClient/src/lib/MessageSchema.js` (725 lines)

### 2. Publish to npm or link locally

**Option A: local link (development)**
```bash
cd packages/protocol
npm link

cd ../../RippleMessengerClient
npm link @ripplemessenger/protocol

cd ../RippleMessengerApp
npm link @ripplemessenger/protocol

cd ../RippleMessengerServer
npm link @ripplemessenger/protocol
```

**Option B: publish to a private npm (production)**
```bash
cd packages/protocol
npm publish --access private
```

## Migration steps (actual execution record)

> The original plan was a 6-week "replace all imports + delete old files" approach. During actual execution
> we switched to the safer "thin re-export shim" approach: the old files became re-exports, and every caller
> needed zero changes. The following records what was actually done.

### Shared package additions

- `ControlActionCode` (8xx control plane) added to `constants.js` + `index.js` + `types/constants.d.ts`, as the single source of truth for the Client/App

### Server migration

**1. Install the dependency** (add `@ripplemessenger/protocol` to `package.json`)

**2. Convert the three files to re-exports:**
- `msg_const.js` → `export { ... } from "@ripplemessenger/protocol"`
- `msg_schema.js` → `export { ... } from "@ripplemessenger/protocol/schema"`
- `msg_validator.js` → `export { MsgValidate } from "@ripplemessenger/protocol/validator"`

**3. Verify:** `import { MsgValidate } from "./msg_validator.js"` in `main.js` needed no change and works as-is

### Client migration

**1. Install the dependency** (add `"@ripplemessenger/protocol": "file:../packages/protocol"` to `package.json`)

**2. Convert the three files:**
- `MessengerConst.js` → `export { ... } from '@ripplemessenger/protocol'`
- `MessageSchema.js` → `export { ... } from '@ripplemessenger/protocol/schema'`
- `MessageSchemaVerifier.js` → change `import { ... } from './MessageSchema'` to `import { ... } from '@ripplemessenger/protocol/schema'` (the `check*Schema` functions are kept unchanged)

**3. Verify:** 20+ callers (`messenger.*.js`, `MessageGenerator.js`, etc.) needed no changes

### App migration

Identical to the Client, with different file paths.

## Migration verification

### 1. Build test

**Server:**
```bash
cd RippleMessengerServer
node main.js
# check the startup log, confirm there are no import errors
```

**Client:**
```bash
cd RippleMessengerClient
npm run build
# check the build output, confirm there are no errors
```

**App:**
```bash
cd RippleMessengerApp
npm run android  # or npm run ios
# check the build and runtime logs
```

### 2. Functional test

**Test scenarios:**
1. connect to the server (Declare message)
2. send/receive bulletins (Bulletin messages)
3. send/receive private chat (PrivateMessage messages)
4. send/receive group chat (GroupMessage messages)
5. file transfer (FileRequest messages)

**Verification points:**
- message validation passes
- ActionCode / ObjectType are recognized correctly
- error messages display correctly (ErrorMessageMap)

### 3. Regression test

Run the existing test suites (if any):
```bash
# Server
npm test

# Client
npm test

# App
npm test
```

## Common problems

### Q1: wrong import path

**Problem:** `Cannot find module '@ripplemessenger/protocol'`

**Resolution:**
```bash
# check node_modules
ls node_modules/@ripplemessenger/protocol

# re-link
npm link @ripplemessenger/protocol

# or reinstall
npm install @ripplemessenger/protocol
```

### Q2: constant value mismatch

**Problem:** a constant value in the old code does not match the protocol package

**Resolution:**
check whether the protocol package's constant definitions are complete. Compare:
- `packages/protocol/src/constants.js`
- `RippleMessengerServer/msg_const.js`
- `RippleMessengerClient/src/lib/MessengerConst.js`

Make sure all constants have been migrated.

### Q3: validation fails but the old code passed

**Problem:** after validating with the protocol package, some messages fail validation

**Resolution:**
1. check whether the schema definitions are complete (some optional fields may be missing)
2. compare `msg_schema.js` against `protocol/src/schema.js`
3. add the missing schemas

### Q4: TypeScript type errors

**Problem:** a TypeScript project is missing type definitions

**Resolution:**
~~add `.d.ts` files to the protocol package~~ — ✅ done (`types/`, `tsc --strict` zero errors, `scripts/types-parity.mjs` 62/62 passing)

Temporary workaround:
```typescript
// types/protocol.d.ts
declare module '@ripplemessenger/protocol' {
  export const ActionCode: any;
  export const ObjectType: any;
  // ... other exports
}
```

## Migration timeline

**Suggested order:**

1. **Week 1: preparation**
   - complete the schema files (~40)
   - test the protocol package's completeness locally
   - create unit tests

2. **Week 2: Server migration**
   - migrate the Server code
   - functional testing
   - deploy to the test environment

3. **Week 3: Client migration**
   - migrate the Client code
   - functional testing
   - build a test version

4. **Week 4: App migration**
   - migrate the App code
   - functional testing
   - build a test version

5. **Week 5: integration testing**
   - joint debugging across all three ends
   - regression testing
   - performance testing

6. **Week 6: release**
   - delete the old code
   - update the documentation
   - official release

## Rollback plan

If a blocking problem is hit during the migration, you can roll back temporarily:

**1. Restore the old files**
```bash
git checkout main -- RippleMessengerServer/msg_const.js
git checkout main -- RippleMessengerServer/msg_schema.js
# do the same for the Client and the App
```

**2. Restore the old imports**
```bash
git checkout main -- src/store/sagas/
```

**3. Reinstall dependencies**
```bash
npm install
```

## Ongoing maintenance

After the migration is complete, the maintenance workflow for the protocol definitions:

**When changing the protocol:**
1. only modify `packages/protocol/src/constants.js` or `schema.js`
2. bump the version number (`package.json`)
3. publish the new version
4. each sub-project updates its dependency version

**Version management:**
- patch update (bug fix): 0.1.0 → 0.1.1
- minor update (new schema added): 0.1.0 → 0.2.0
- major update (breaking change): 0.1.0 → 1.0.0

---

Last updated: 2026-11-13 (migration complete on all three ends, re-export shim approach, parity 43/43 + 100/100 all green)
