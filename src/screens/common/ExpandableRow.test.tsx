import { Table, TableBody, TableCell } from "@mui/material";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { ExpandableRow } from "./ExpandableRow";

// 펼치는 줄: 펼침 단추(aria-expanded, Enter·Space), 펼칠 때만 안쪽을 그리고 조회한다.

let reads = 0;
beforeEach(() => {
  reads = 0;
});

function Locations() {
  const query = useQuery({
    queryKey: ["위치별"],
    queryFn: () => {
      reads += 1;
      return Promise.resolve(["A-01 3", "B-02 2"]);
    },
  });
  return (
    <ul>
      {query.data?.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

function open() {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Table>
        <TableBody>
          <ExpandableRow
            label="UPS-100 위치별 수량"
            colSpan={3}
            cells={
              <>
                <TableCell>UPS-100</TableCell>
                <TableCell>
                  <a href="/allocations">5</a>
                </TableCell>
              </>
            }
          >
            <Locations />
          </ExpandableRow>
        </TableBody>
      </Table>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

it("접혀 있으면 안쪽을 그리지 않고 조회도 하지 않는다. 펼치면 그때 읽는다", async () => {
  const ui = open();
  const toggle = screen.getByRole("button", { name: "UPS-100 위치별 수량" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
  expect(reads).toBe(0);

  await ui.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(await screen.findByText("A-01 3")).toBeInTheDocument();
  expect(reads).toBe(1);
  expect(document.getElementById(toggle.getAttribute("aria-controls")!)).toContainElement(
    screen.getByRole("list"),
  );

  await ui.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  await waitFor(() => expect(screen.queryByRole("list")).not.toBeInTheDocument());
});

it("키보드 Enter·Space로 펼치고 접는다", async () => {
  const ui = open();
  const toggle = screen.getByRole("button", { name: "UPS-100 위치별 수량" });
  await ui.tab();
  expect(toggle).toHaveFocus();
  await ui.keyboard("{Enter}");
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  await ui.keyboard(" ");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
});

it("줄의 빈 곳을 눌러도 펼치고, 줄 안의 링크는 펼치지 않는다", async () => {
  const ui = open();
  const toggle = screen.getByRole("button", { name: "UPS-100 위치별 수량" });
  screen.getByRole("link", { name: "5" }).addEventListener("click", (e) => e.preventDefault());
  await ui.click(screen.getByRole("link", { name: "5" }));
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  await ui.click(screen.getByText("UPS-100"));
  expect(toggle).toHaveAttribute("aria-expanded", "true");
});
