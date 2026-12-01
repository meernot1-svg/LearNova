# Security Specification - Learnify

## Data Invariants
1. Materials must have a valid subject from the allowed list.
2. Only Mentors can create/update/delete Materials and Courses.
3. Students can only read Materials and Courses.
4. Users can only update their own profile (limited fields).
5. Progress records can only be created/updated by the Student they belong to.
6. Identity fields (uid, mentorId, userId) must match the authenticated user.
7. Saved quizzes (`/savedQuizzes/{quizId}`) and lab results (`/labResults/{resultId}`) are private to the owning user (or Admin), require verified email for writes, enforce strict schema + size limits, and keep `id`, `userId`, and `createdAt` immutable.
8. Exam schedules (`/examSchedules/{examId}`) and study checklist items (`/studyChecklistItems/{taskId}`) are strictly private to the owning user (or Admin), enforce verified-email writes, `id == pathVar`, strict enum/length/integer bounds, server-validated timestamps (`createdAt`, `updatedAt`), and action-scoped `affectedKeys().hasOnly(...)` updates.
9. 1v1 Quiz Battle rooms (`/quizBattles/{roomCode}`) require strict 4-digit `roomCode` IDs (`^[0-9]{4}$`), allow single-doc `get` for signed-in users with the room code while restricting `list` to host/guest/admin, isolate `join`, `start`, `hostProgress`, and `guestProgress` update branches with monotonic scores/counts, lock immutable `questions` and `createdAt`, enforce terminal `'finished'` state immutability, and require verified email for writes.
10. Mistake Vault (`/mistakeVault/{mistakeId}`) is strictly private to the owning user (or Admin), requires verified email for writes, enforces `id == mistakeId`, `userId == request.auth.uid`, valid source enums, length limits, server timestamps, immutable `id`/`userId`/`source`/`question`/`createdAt`, and restricts updates to spaced-repetition review fields (`intervalDays`, `repetitions`, `mastered`, `nextReviewAt`, `explanation`, `updatedAt`).
11. Stored Files (`/storedFiles/{fileId}` and `/storedFiles/{fileId}/chunks/{chunkId}`) allow signed-in `get` (with `list` restricted to uploader/Admin on parent and disabled on chunks), restrict `create`/`delete` to verified-email Mentors/Admins owning the upload, validate `sizeBytes <= 12MB`, `chunkCount <= 26`, parent-child Master Gate `exists`/`get` ownership & `index < chunkCount`, and keep all uploaded files immutable (`update: if false`).

## The "Dirty Dozen" Payloads (Rejected)
1. **Identity Spoofing**: Student tries to create a Material as a Mentor.
2. **Role Escalation**: Student tries to change their role to 'Mentor' in their own profile.
3. **Ghost Field Mutation**: Adding `isVerified: true` to a User document.
4. **Orphaned Material**: Creating a Material without a valid subject.
5. **Cross-User Progress**: Student A trying to update the progress of Student B.
6. **Resource Poisoning**: Extremely long title (e.g., 2MB string) in Material.
7. **Bypassing Relation**: Creating a course with a `mentorId` that isn't the current user.
8. **Shadow Update**: Updating a Material's `createdAt` timestamp.
9. **Invalid Subject**: Setting subject to 'Magic'.
10. **Unauthorized Delete**: Student trying to delete a Course.
11. **Malicious ID**: Creating a User with ID `./../malicious`.
12. **PII Leak**: Unauthenticated user trying to read all user profiles.

## Test Runner (Mock Logic)
The tests will verify that all above payloads return `PERMISSION_DENIED`.
