import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { QueryNotice, QueryState, useOpened } from "./QueryState";

// 불러오는 중·오류·다시 읽다 실패한 것의 알림. 화면마다 값이 남는지는 폴더별 *-reread.test.tsx에서 본다.

const STALE = /^최신 내용을 불러오지 못했습니다/;
const FAILED = /^요청을 처리하지 못했습니다/;

/** 조회 이름 → 답. 없으면 실패한다. */
let answers: Record<string, string>;
let reads: string[];
beforeEach(() => {
  answers = {};
  reads = [];
});

const useRead = (name: string) =>
  useQuery({
    queryKey: [name],
    retry: false,
    queryFn: () => {
      reads.push(name);
      return name in answers
        ? Promise.resolve(answers[name]!)
        : Promise.reject(new Error("연결 실패"));
    },
  });

function Page({ opened }: { opened?: boolean }) {
  const document = useRead("문서");
  const product = useRead("제품");
  return (
    <QueryState
      query={document}
      others={[product]}
      opened={opened}
      notFound="없는 문서입니다."
      back={{ to: "/", label: "목록" }}
    >
      {(data) => (
        <>
          <QueryNotice query={product} />
          <input aria-label={data} />
        </>
      )}
    </QueryState>
  );
}

function open(page = <Page />, queryClient = createQueryClient()) {
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

it("처음부터 못 읽었으면 폼 대신 오류를 보이고, 다시 시도는 못 읽은 것만 읽는다", async () => {
  answers = { 문서: "PO-1" };
  open();
  const ui = userEvent.setup();
  const retry = await screen.findByRole("button", { name: "다시 시도" });
  expect(screen.getByRole("alert")).toHaveTextContent(FAILED);
  expect(screen.getByRole("link", { name: "목록" })).toBeInTheDocument();
  expect(screen.queryByLabelText("PO-1")).not.toBeInTheDocument();
  expect(screen.queryByText(STALE)).not.toBeInTheDocument();

  answers = { 문서: "PO-1", 제품: "케이블" };
  reads = [];
  await ui.click(retry);
  expect(await screen.findByLabelText("PO-1")).toBeInTheDocument();
  expect(reads).toEqual(["제품"]);
});

it("연 뒤에는 새로 기다릴 조회가 실패해도 폼을 내리지 않고, 그 조회의 오류만 보인다", async () => {
  answers = { 문서: "PO-1" };
  open(<Page opened />);
  expect(await screen.findByLabelText("PO-1")).toBeInTheDocument();
  expect(await screen.findByRole("alert")).toHaveTextContent(FAILED);
});

it("열기 전(false)에는 앞서 읽은 것이 있어도 새로 읽을 때까지 불러오는 중을 보이고, 한 번 읽은 뒤에는 다시 읽어도 그대로 둔다", async () => {
  answers = { 문서: "PO-1", 제품: "케이블" };
  const queryClient = createQueryClient();
  queryClient.setQueryData(["문서"], "PO-옛것");
  queryClient.setQueryData(["제품"], "케이블");
  open(<Page opened={false} />, queryClient);
  expect(screen.getByLabelText("불러오는 중")).toBeInTheDocument();
  expect(await screen.findByLabelText("PO-1")).toBeInTheDocument();

  void act(() => void queryClient.invalidateQueries());
  expect(queryClient.isFetching()).toBe(2);
  expect(screen.getByLabelText("PO-1")).toBeInTheDocument();
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
});

it("안팎의 조회가 함께 다시 읽다 실패해도 한 줄만 알리고, 다시 시도는 실패한 것을 모두 읽는다", async () => {
  answers = { 문서: "PO-1", 제품: "케이블" };
  const queryClient = open();
  const ui = userEvent.setup();
  const input = await screen.findByLabelText("PO-1");
  await ui.type(input, "넣던 값");
  answers = {};
  await act(() => queryClient.invalidateQueries());
  expect(await screen.findAllByText(STALE)).toHaveLength(1);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  answers = { 문서: "PO-1", 제품: "케이블" };
  reads = [];
  await ui.click(screen.getByRole("button", { name: "다시 시도" }));
  await act(() => Promise.resolve());
  expect(reads.sort()).toEqual(["문서", "제품"]);
  expect(screen.queryByText(STALE)).not.toBeInTheDocument();
  expect(input).toBeInTheDocument();
  expect(input).toHaveValue("넣던 값");
});

it("useOpened는 새로 읽기가 끝난 값을 붙잡고, 대상이 바뀌면 새로 붙잡는다", () => {
  const { result, rerender } = renderHook(
    ({ id, value, settled }: { id: string; value?: string; settled: boolean }) =>
      useOpened(id, value, settled),
    { initialProps: { id: "a", value: "앞서 읽어 둔 것" as string | undefined, settled: false } },
  );
  expect(result.current).toBeUndefined();
  rerender({ id: "a", value: "새로 읽은 것", settled: true });
  expect(result.current).toBe("새로 읽은 것");
  rerender({ id: "a", value: "다시 읽은 것", settled: true });
  expect(result.current).toBe("새로 읽은 것");
  rerender({ id: "a", value: undefined, settled: true });
  expect(result.current).toBe("새로 읽은 것");
  rerender({ id: "b", value: undefined, settled: false });
  expect(result.current).toBeUndefined();
  rerender({ id: "b", value: "다른 것", settled: true });
  expect(result.current).toBe("다른 것");
  // 앞서 연 대상으로 돌아와도 그때의 값을 다시 쓰지 않는다.
  rerender({ id: "a", value: "옛 것", settled: false });
  expect(result.current).toBeUndefined();
});
