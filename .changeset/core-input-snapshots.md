---
"@freestylejs/ani-core": minor
---

- Animation descriptions snapshot numeric target containers and composition child arrays. Owned containers are frozen, while caller containers and custom timing objects are not. Reused RAF and WAAPI plans retain their meaning after caller input mutation.
- Emitted ESM/CJS keyframe declarations admit optional fields in their index signature, so strict TypeScript consumers compile with or without `exactOptionalPropertyTypes`; `skipLibCheck` is not required.
