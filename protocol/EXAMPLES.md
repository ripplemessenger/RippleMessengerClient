# Protocol Shared Package Migration Examples

This document provides concrete code migration examples, showing how to migrate existing code onto `@ripplemessenger/protocol`.

> **Status**: the package's schemas are complete (36 exports, byte-identical to the Server, `npm test` all green),
> so the examples in this document can be followed as-is. See `MIGRATION.md` for the migration order and timeline.

## Example 1: Server message validation

### Before (Server/main.js)

```javascript
import { ActionCode, ObjectType, MessageCode } from './msg_const.js';
import { MsgValidate } from './msg_schema.js';

async function checkMessage(ws, message, isFromNode = false) {
  const connAddress = fetchConnAddress(ws);
  ConsoleInfo(`Client Message from ${connAddress}:`, message);
  
  const json = MsgValidate(message);
  if (json === false) {
    ConsoleWarn('Schema validation FAILED');
    ws.send(GenServerNotifyError(
      MessageCode.JsonSchemaInvalid,
      'JSON schema validation failed'
    ));
    terminateConn(ws, 'schema_validation_failed');
    return;
  }
  
  if (json.ObjectType) {
    await handleObject(connAddress, message, json, isFromNode);
  } else if (json.Action) {
    await handleAction(connAddress, message, json);
  }
}
```

### After

```javascript
import { ActionCode, ObjectType, MessageCode, validateMessage } from '@ripplemessenger/protocol';

async function checkMessage(ws, message, isFromNode = false) {
  const connAddress = fetchConnAddress(ws);
  ConsoleInfo(`Client Message from ${connAddress}:`, message);
  
  let json;
  try {
    json = JSON.parse(message);
  } catch {
    ConsoleWarn('JSON parse failed');
    ws.send(GenServerNotifyError(
      MessageCode.JsonSchemaInvalid,
      'Invalid JSON format'
    ));
    terminateConn(ws, 'json_parse_failed');
    return;
  }
  
  if (!validateMessage(json)) {
    ConsoleWarn('Schema validation FAILED');
    ws.send(GenServerNotifyError(
      MessageCode.JsonSchemaInvalid,
      'JSON schema validation failed'
    ));
    terminateConn(ws, 'schema_validation_failed');
    return;
  }
  
  if (json.ObjectType) {
    await handleObject(connAddress, message, json, isFromNode);
  } else if (json.Action) {
    await handleAction(connAddress, message, json);
  }
}
```

### Key changes

1. Imports move from local files to the protocol package
2. `MsgValidate(message)` becomes `JSON.parse() + validateMessage()`
3. JSON parse failures are handled explicitly

---

## Example 2: Client WebSocket message handling

### Before (Client/src/store/sagas/messenger.ws.js)

```javascript
import { ActionCode, ObjectType, MessageCode } from '../../lib/MessengerConst';
import { checkBulletinSchema, checkPrivateMessageSchema } from '../../lib/MessageSchemaVerifier';

function* handleWebSocketMessage(message) {
  let json;
  try {
    json = JSON.parse(message.data);
  } catch (e) {
    Logger.error('[WS] Invalid JSON:', e);
    return;
  }
  
  if (json.ObjectType === ObjectType.Bulletin) {
    if (!checkBulletinSchema(json)) {
      Logger.warn('[WS] Invalid bulletin schema');
      return;
    }
    yield call(CacheBulletin, json);
  } else if (json.ObjectType === ObjectType.PrivateMessage) {
    if (!checkPrivateMessageSchema(json)) {
      Logger.warn('[WS] Invalid private message schema');
      return;
    }
    yield call(processPrivateMessage, json);
  }
}
```

### After

```javascript
import { ActionCode, ObjectType, MessageCode, validateObject } from '@ripplemessenger/protocol';

function* handleWebSocketMessage(message) {
  let json;
  try {
    json = JSON.parse(message.data);
  } catch (e) {
    Logger.error('[WS] Invalid JSON:', e);
    return;
  }
  
  if (!validateObject(json)) {
    Logger.warn('[WS] Invalid object schema');
    return;
  }
  
  if (json.ObjectType === ObjectType.Bulletin) {
    yield call(CacheBulletin, json);
  } else if (json.ObjectType === ObjectType.PrivateMessage) {
    yield call(processPrivateMessage, json);
  }
}
```

### Key changes

1. Imports unified onto the protocol package
2. Multiple `check*Schema()` functions collapse into a single `validateObject()`
3. Validation logic is centralized in one place — no more 27 `chk*` wrapper functions

> **Note**: the Server-side entry point should keep using `MsgValidate` (which returns the parsed object),
> because existing code depends on its return value; `validateObject()` returns a boolean and suits
> newly written conditional branches.
> See the "Semantics note" in `README.md` for the difference between the two.

---

## Example 3: Message generator

### Before (Client/src/lib/MessageGenerator.js)

```javascript
import { ActionCode, Epoch } from './MessengerConst';
import * as rippleKeyPairs from 'ripple-keypairs';

export function genDeclare(publicKey, privateKey, url) {
  const message = {
    Action: ActionCode.Declare,
    Timestamp: Date.now(),
    PublicKey: publicKey,
  };
  
  if (url) {
    message.URL = url;
  }
  
  const hash = /* compute signature */;
  message.Signature = rippleKeyPairs.sign(hash, privateKey);
  
  return JSON.stringify(message);
}
```

### After

```javascript
import { ActionCode, Epoch } from '@ripplemessenger/protocol';
import * as rippleKeyPairs from 'ripple-keypairs';

export function genDeclare(publicKey, privateKey, url) {
  const message = {
    Action: ActionCode.Declare,
    Timestamp: Date.now(),
    PublicKey: publicKey,
  };
  
  if (url) {
    message.URL = url;
  }
  
  const hash = /* compute signature */;
  message.Signature = rippleKeyPairs.sign(hash, privateKey);
  
  return JSON.stringify(message);
}
```

### Key changes

1. Only the import path changes; the function logic is untouched
2. Stays compatible with existing code

---

## Example 4: Error message display

### Before (Client/src/store/slices/CommonSlice.js)

```javascript
import { MessageCode } from '../../lib/MessengerConst';

const ErrorMessages = {
  [MessageCode.KickedByNewConn]: 'Disconnected — new login detected',
  [MessageCode.ServerShutdown]: 'Server is shutting down',
  // ...
};

export function showError(code) {
  const message = ErrorMessages[code] || 'Unknown error';
  // display the error message
}
```

### After

```javascript
import { MessageCode, ErrorMessageMap } from '@ripplemessenger/protocol';

export function showError(code) {
  const message = ErrorMessageMap[code] || 'Unknown error';
  // display the error message
}
```

### Key changes

1. Uses the `ErrorMessageMap` provided by the protocol package
2. Removes the local error-message map

---

## Example 5: App message validation (React Native)

### Before (App/src/store/sagas/messenger.ws.js)

```javascript
import { ActionCode, ObjectType } from '../../lib/MessengerConst';
import { checkGroupMessageSchema } from '../../lib/MessageSchemaVerifier';

function* handleGroupMessage(json) {
  if (!checkGroupMessageSchema(json)) {
    Logger.warn('[GroupMsg] Invalid schema');
    return;
  }
  
  // handle the group message
  yield call(cacheGroupMessage, json);
}
```

### After

```javascript
import { ActionCode, ObjectType, validateObject } from '@ripplemessenger/protocol';

function* handleGroupMessage(json) {
  if (!validateObject(json)) {
    Logger.warn('[GroupMsg] Invalid schema');
    return;
  }
  
  // handle the group message
  yield call(cacheGroupMessage, json);
}
```

### Key changes

1. Unified validation function interface
2. Consistent with the Client

---

## Example 6: Batch migration script

To speed up the migration, you can use a script to replace import statements in bulk:

### replace-imports.js

```javascript
const fs = require('fs');
const path = require('path');
const glob = require('glob');

// find all files that need migrating
const files = glob.sync('src/**/*.js');

files.forEach(file => {
  let content = fs.readFileSync(file, 'utf8');
  let modified = false;
  
  // replace constant imports
  if (content.includes("from '../../lib/MessengerConst'") ||
      content.includes("from '../lib/MessengerConst'")) {
    content = content.replace(
      /from ['"]\.\.\/\.\.\/lib\/MessengerConst['"]/g,
      "from '@ripplemessenger/protocol'"
    );
    content = content.replace(
      /from ['"]\.\.\/lib\/MessengerConst['"]/g,
      "from '@ripplemessenger/protocol'"
    );
    modified = true;
  }
  
  // replace schema validation functions
  if (content.includes('checkBulletinSchema')) {
    content = content.replace(/checkBulletinSchema/g, 'validateObject');
    content = content.replace(
      /from ['"]\.\.\/\.\.\/lib\/MessageSchemaVerifier['"]/g,
      "from '@ripplemessenger/protocol'"
    );
    modified = true;
  }
  
  if (modified) {
    fs.writeFileSync(file, content, 'utf8');
    console.log(`Updated: ${file}`);
  }
});
```

### Usage

```bash
# run inside the Client or App directory
node scripts/replace-imports.js
```

---

## Migration checklist

After completing the migration, verify with the following checklist:

### 1. Import check

```bash
# check whether any old imports remain
grep -r "from '.*MessengerConst'" src/
grep -r "from '.*MessageSchema'" src/
grep -r "from './msg_const'" .
grep -r "from './msg_schema'" .

# should return empty results
```

### 2. Build check

```bash
# Server
cd RippleMessengerServer
node main.js
# should start normally, with no import errors

# Client
cd RippleMessengerClient
npm run build
# should build successfully

# App
cd RippleMessengerApp
npm run android
# should run normally
```

### 3. Functional check

Test the following scenarios:

- [ ] Declare message (connecting to the server)
- [ ] sending/receiving bulletins
- [ ] sending/receiving private chat
- [ ] sending/receiving group chat
- [ ] file upload/download
- [ ] error messages display correctly

### 4. Performance check

- [ ] no noticeable drop in message validation performance
- [ ] WebSocket message handling works normally
- [ ] no memory leaks

---

## Rollback steps

If the migration runs into problems, roll back with the following steps:

```bash
# 1. restore the old files
git checkout HEAD -- src/lib/MessengerConst.js
git checkout HEAD -- src/lib/MessageSchema.js
git checkout HEAD -- src/lib/MessageSchemaVerifier.js

# 2. restore the old imports
git checkout HEAD -- src/store/sagas/

# 3. uninstall the protocol package
npm uninstall @ripplemessenger/protocol

# 4. reinstall dependencies
npm install

# 5. rebuild
npm run build
```

---

## Common problem resolution

### Q1: build fails — module not found

**Error message:**
```
Error: Cannot find module '@ripplemessenger/protocol'
```

**Resolution:**
```bash
# confirm the package is installed
npm list @ripplemessenger/protocol

# if it is not installed, re-link or install it
npm link @ripplemessenger/protocol
# or
npm install @ripplemessenger/protocol
```

### Q2: runtime error — validation fails

**Error message:**
```
[WS] Schema validation FAILED
```

**Resolution:**
1. check whether the protocol package's schemas are complete
2. compare the old schemas against the new ones
3. add any missing optional fields

### Q3: TypeScript type errors

**Error message:**
```
Could not find a declaration file for module '@ripplemessenger/protocol'
```

**Resolution:**

create a temporary type declaration:

```typescript
// types/protocol.d.ts
declare module '@ripplemessenger/protocol' {
  export const ActionCode: {
    Declare: number;
    AvatarRequest: number;
    // ... other constants
  };
  
  export const ObjectType: {
    Nothing: number;
    ECDH: number;
    // ... other constants
  };
  
  export function validateMessage(message: any): boolean;
  export function validateAction(message: any): boolean;
  export function validateObject(message: any): boolean;
}
```

---

Last updated: 2024-11-12
