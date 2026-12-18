import { Button } from "@mui/material";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ME_KEY } from "../../auth/me";
import { createQueryClient } from "../../queryClient";
import { PermissionHint } from "./PermissionHint";

// 권한 안내: 권한이 있으면 버튼, 없으면 누가 하는지 한 줄.

function open(permissions: string[], need: "CLOSING" | ["CLOSING", "AUDIT_VIEW"] = "CLOSING") {
  const queryClient = createQueryClient();
  queryClient.setQueryData(ME_KEY, { id: "u1", name: "김조회", permissions });
  render(
    <QueryClientProvider client={queryClient}>
      <PermissionHint need={need} text="잔량 마감은 마감 권한자가 합니다">
        <Button>잔량 마감</Button>
      </PermissionHint>
    </QueryClientProvider>,
  );
}

it("권한이 있으면 버튼을 보이고 안내는 없다", () => {
  open(["CLOSING"]);
  expect(screen.getByRole("button", { name: "잔량 마감" })).toBeInTheDocument();
  expect(screen.queryByText("잔량 마감은 마감 권한자가 합니다")).not.toBeInTheDocument();
});

it("권한이 없으면 버튼 자리에 안내 한 줄을 보인다", () => {
  open(["STOCK_OPERATE"]);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(screen.getByText("잔량 마감은 마감 권한자가 합니다")).toBeInTheDocument();
});

it("여러 권한은 모두 있어야 한다(그리고)", () => {
  open(["CLOSING"], ["CLOSING", "AUDIT_VIEW"]);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(screen.getByText("잔량 마감은 마감 권한자가 합니다")).toBeInTheDocument();
});
