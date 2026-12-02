// 백엔드 저장소에 커밋된 OpenAPI 파일로 API 타입을 만든다 (docs/dev/tech-stack.md 3절).
// ../backend/docs/api/openapi.json → src/api/openapi.json, src/api/schema.d.ts
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";

const source = "../backend/docs/api/openapi.json";
const target = "src/api/openapi.json";

if (!existsSync(source)) {
  console.error(`${source}이 없습니다. 백엔드 저장소를 ../backend에 받아 두세요.`);
  process.exit(1);
}
copyFileSync(source, target);
execFileSync(
  process.execPath,
  ["node_modules/openapi-typescript/bin/cli.js", target, "-o", "src/api/schema.d.ts"],
  { stdio: "inherit" },
);
