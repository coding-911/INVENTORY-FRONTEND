import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { ME_KEY } from "../../auth/me";
import { createQueryClient } from "../../queryClient";
import { BusinessDateField, daysBefore, today } from "./work";

// 업무 날짜 칸(RL11): 7일 제한을 늘 알리고, 범위 밖 날짜는 보내기 전에 그 칸에 알린다.

function Field({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return <BusinessDateField value={value} onChange={setValue} />;
}

function open(permissions: string[], initial: string) {
  const queryClient = createQueryClient();
  queryClient.setQueryData(ME_KEY, { id: "u1", name: "김처리", permissions });
  render(
    <QueryClientProvider client={queryClient}>
      <Field initial={initial} />
    </QueryClientProvider>,
  );
  return screen.getByLabelText("처리 날짜");
}

it("7일 제한을 도움말로 알리고, 범위 안이면 오류가 없다", () => {
  const field = open(["STOCK_OPERATE"], today());
  expect(field).not.toHaveAttribute("aria-invalid", "true");
  expect(screen.getByText("7일 전까지. 더 지난 날짜는 기록 정정 권한자가 넣습니다")).toBeVisible();
});

it("7일보다 지난 날짜를 넣으면 보내기 전에 칸에 알린다", () => {
  const field = open(["STOCK_OPERATE"], daysBefore(today(), 8));
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(
    screen.getByText(
      `7일 전(${daysBefore(today(), 7)})보다 지난 날짜는 기록 정정 권한자가 넣습니다`,
    ),
  ).toBeVisible();
});

it("오늘 뒤 날짜는 막는다", () => {
  const tomorrow = daysBefore(today(), -1);
  open(["STOCK_OPERATE"], tomorrow);
  expect(screen.getByText("오늘 뒤 날짜는 넣을 수 없습니다")).toBeVisible();
});

it("기록 정정 권한이 있으면 제한도 도움말도 없다", () => {
  const field = open(["STOCK_OPERATE", "RECORD_CORRECT"], daysBefore(today(), 30));
  expect(field).not.toHaveAttribute("aria-invalid", "true");
  expect(screen.queryByText(/7일 전/)).not.toBeInTheDocument();
});
