import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { EXPORTED_NAME, exportHandler, mockDownload } from "../../test-export";
import { ExportButton } from "./ExportButton";

const PATH = "/api/v1/inventory/stock/export";
const urls: URL[] = [];

const server = setupServer(exportHandler(PATH, urls));

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  urls.length = 0;
});
afterAll(() => server.close());

function renderButton() {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <ExportButton
        path={PATH}
        query={{
          keyword: "UPS",
          stockCondition: ["AVAILABLE", "DEFECTIVE"],
          groupBy: "LOCATION",
          page: 3,
          size: 100,
          sort: ["locationName,desc"],
        }}
        fileName="기본.csv"
      />
    </QueryClientProvider>,
  );
}

describe("목록 내보내기(CSV) 버튼", () => {
  it("TB11 목록 조건에서 쪽만 빼고 보내, 서버가 준 이름으로 내려받는다", async () => {
    const download = mockDownload();
    renderButton();
    await userEvent.setup().click(screen.getByRole("button", { name: "내보내기(CSV)" }));

    await waitFor(() => expect(download.names).toEqual([EXPORTED_NAME]));
    const url = urls[0]!;
    expect(url.searchParams.get("keyword")).toBe("UPS");
    expect(url.searchParams.getAll("stockCondition")).toEqual(["AVAILABLE", "DEFECTIVE"]);
    expect(url.searchParams.get("groupBy")).toBe("LOCATION");
    expect(url.searchParams.get("sort")).toBe("locationName,desc");
    expect(url.searchParams.has("page")).toBe(false);
    expect(url.searchParams.has("size")).toBe(false);
    expect(download.created.mock.calls[0]![0]).toBeInstanceOf(Blob);
    await waitFor(() => expect(download.revoked).toHaveBeenCalledWith("blob:csv"));
    expect(screen.getByRole("button", { name: "내보내기(CSV)" })).toBeEnabled();
  });

  it("TB11 너무 많으면 서버 문구를 버튼 옆에 보이고 내려받지 않는다", async () => {
    const message = "내보낼 줄이 너무 많습니다. 조건을 좁혀 주세요 (최대 50,000줄)";
    server.use(
      http.get(`*${PATH}`, () =>
        HttpResponse.json(
          { status: 400, code: "EXPORT_TOO_LARGE", message, data: null },
          { status: 400 },
        ),
      ),
    );
    const download = mockDownload();
    renderButton();
    await userEvent.setup().click(screen.getByRole("button", { name: "내보내기(CSV)" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(download.names).toEqual([]);
  });
});
