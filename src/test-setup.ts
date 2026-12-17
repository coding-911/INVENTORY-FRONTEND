import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// vitest globals를 쓰지 않아 Testing Library가 화면을 자동으로 치우지 못한다.
afterEach(() => {
  cleanup();
  // 다닌 길·바로가기·접은 그룹이 다음 테스트로 넘어가지 않게 한다.
  sessionStorage.clear();
  localStorage.clear();
});

// jsdom에는 화면 스크롤이 없다(화면을 옮기면 맨 위로 올린다, AppLayout).
window.scrollTo = () => undefined;
