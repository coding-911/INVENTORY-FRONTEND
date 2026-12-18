import { expect, it } from "vitest";
import { GLOSSARY } from "./glossary";

// 모듈을 넘는 말의 뜻: 툴팁에 들어가는 짧은 문장.

it("여덟 개 말의 뜻이 모두 있고, 툴팁에 맞게 짧은 문장이다", () => {
  expect(Object.keys(GLOSSARY)).toEqual([
    "allocation",
    "allocatable",
    "received",
    "planned",
    "convert",
    "stockProject",
    "direct",
    "closeRemaining",
  ]);
  for (const meaning of Object.values(GLOSSARY)) {
    expect(meaning).toMatch(/다\.$/);
    expect(meaning.length).toBeLessThanOrEqual(120);
  }
});
