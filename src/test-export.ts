import { http, HttpResponse } from "msw";
import { onTestFinished, vi } from "vitest";

/** 서버가 준 파일 이름("재고.csv"를 UTF-8로 인코딩). */
export const EXPORTED_NAME = "재고.csv";

/** 목록 내보내기(CSV) 응답. 받은 주소를 urls에 쌓는다. */
export function exportHandler(path: string, urls: URL[]) {
  return http.get(`*${path}`, ({ request }) => {
    urls.push(new URL(request.url));
    return new HttpResponse("\uFEFFa,b\r\n", {
      headers: {
        "Content-Type": "text/csv; charset=UTF-8",
        "Content-Disposition": "attachment; filename*=UTF-8''%EC%9E%AC%EA%B3%A0.csv",
      },
    });
  });
}

/**
 * 브라우저 내려받기를 흉내 낸다(jsdom에는 createObjectURL이 없고 링크를 누르면 이동하려 한다). 눌린 링크의 파일 이름을
 * names에 쌓고, 테스트가 끝나면 되돌린다.
 */
export function mockDownload() {
  const names: string[] = [];
  const created = vi.fn<(blob: Blob) => string>(() => "blob:csv");
  const revoked = vi.fn<(url: string) => void>();
  const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  URL.createObjectURL = created;
  URL.revokeObjectURL = revoked;
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  onTestFinished(() => {
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
    click.mockRestore();
  });
  return { names, created, revoked };
}
