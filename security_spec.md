# Security Specification — BordirTrack (Firestore Security Rules)

## Access Model Note
Per explicit user requirements, this internal embroidery workshop tracking application uses a **PIN-based role screen without Google/Firebase Authentication** so branch operators on workshop mobile phones connect directly to Cloud Firestore.
Therefore, Firestore Security Rules enforce **strict Zero-Trust Data Integrity, Volumetric Bounds, Schema Allowlisting, Path Variable Hardening, Action-Based Update Allowlists, Immutable Audit Timestamps, and Subcollection Parent Existence Checks** while permitting direct client access for the defined internal collections.

---

## 1. Data Invariants
1. **Default Deny**: Any collection path other than `/workOrders/{spkId}` and `/workOrders/{spkId}/logs/{logId}` MUST be denied (`allow read, write: if false;`).
2. **Strict Schema & No Shadow Fields**: Every `WorkOrder` document MUST have all required keys and ONLY allowlisted keys.
3. **Branch & Status Enums**: `branch` MUST be one of `Bordir KTJ`, `Bordir Sakura`, `Bordir Candi Abang`; `priority` MUST be `Normal` or `Urgent`; `dstStatus` MUST be `Ready` or `Belum Ready`; `status` MUST be `active` or `completed`.
4. **Active Points Guard**: `activePoints` MUST be a list of 1–7 unique-domain values restricted to `['Dada Kiri', 'Dada Kanan', 'Lengan Kiri', 'Lengan Kanan', 'Badan Depan', 'Badan Belakang', 'Saku']`.
5. **Progress Map Guard**: `progress` MUST be a map containing only valid embroidery point keys with integer values between `0` and `1000000`.
6. **Volumetric Limits (Anti-DoW)**: Every string has strict `.size()` limits (`designImage <= 350000`, `noSpk <= 50`, `namaSpk <= 120`, `holdReason <= 250`, etc.).
7. **Path Variable Hardening**: Every single-document operation validates `isValidId(spkId)` / `isValidId(logId)` against `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
8. **Temporal & Immutability Integrity**: `createdAt == request.time` on create, `createdAt == existing().createdAt` on update, and `updatedAt == request.time` on both create and update.
9. **Parent-Child Log Integrity**: Every `ActivityLog` under `/workOrders/{spkId}/logs/{logId}` MUST match `incoming().spkId == spkId`, verify parent existence (`exists(...) || existsAfter(...)`), and forbid updates (append-only audit trail).

---

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Shadow Field Injection**: Creating a `WorkOrder` with an extra `isAdmin: true` ghost field.
2. **Unlisted Collection Access**: Reading or writing `/secrets/config` or `/users/admin`.
3. **ID Poisoning**: Creating a `WorkOrder` with a 300-character document ID containing spaces or `$` symbols.
4. **Invalid Branch Enum**: Setting `branch: "Bordir Palsu"`.
5. **Empty Active Points**: Setting `activePoints: []`.
6. **Unauthorized Point Name**: Setting `activePoints: ["Topi"]`.
7. **Negative Target Qty**: Setting `targetQty: -50` or `targetQty: 0`.
8. **Oversized Design Image (DoW)**: Sending a 500,000-byte string in `designImage`.
9. **Malformed Deadline Date**: Setting `deadline: "besok"` instead of `YYYY-MM-DD`.
10. **Immutable `createdAt` Tampering**: Updating an existing SPK while modifying `createdAt`.
11. **Progress Percent Out of Bounds**: Updating `progressPercent: 150`.
12. **Activity Log Tampering**: Attempting to `update` an existing document in `/workOrders/{spkId}/logs/{logId}` or creating a log with mismatched `spkId`.
