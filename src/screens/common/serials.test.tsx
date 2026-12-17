import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { duplicateSerials, SerialListField, serialProblem, serialsOf } from "./serials";

describe("시리얼 목록", () => {
  it("줄바꿈·쉼표·탭으로 나누고 앞뒤 공백과 빈 것을 뺀다", () => {
    expect(serialsOf(" SN-1\r\nSN-2, SN-3\tSN 4\n\n,\n")).toEqual(["SN-1", "SN-2", "SN-3", "SN 4"]);
    expect(serialsOf(" \n ")).toEqual([]);
  });

  it("두 번 넣은 시리얼을 한 번씩, 앞 5개까지 이름으로 알린다", () => {
    expect(duplicateSerials(["A", "B", "C"])).toBeUndefined();
    expect(duplicateSerials(["A", "B", "A", "A"])).toBe("두 번 넣은 시리얼이 있습니다: A");
    const seven = ["1", "2", "3", "4", "5", "6", "7"];
    expect(duplicateSerials([...seven, ...seven])).toBe(
      "두 번 넣은 시리얼이 있습니다: 1, 2, 3, 4, 5 외 2개",
    );
  });

  it("수량보다 많으면 그것을 먼저 알리고, 모자라거나 수량을 모르면 막지 않는다", () => {
    expect(serialProblem(["A", "A"], 1)).toBe("시리얼이 수량보다 많습니다 (시리얼 2 / 수량 1)");
    expect(serialProblem(["A", "A"], undefined)).toBe("두 번 넣은 시리얼이 있습니다: A");
    const many = Array.from({ length: 1006 }, (_, i) => `S${i}`);
    expect(serialProblem(many, 1005)).toBe(
      "시리얼이 수량보다 많습니다 (시리얼 1,006 / 수량 1,005)",
    );
    expect(duplicateSerials([...many, ...many])).toMatch(/ 외 1,001개$/);
    expect(serialProblem(["A"], 3)).toBeUndefined();
    expect(serialProblem(["A", "B"], undefined)).toBeUndefined();
  });
});

describe("시리얼 칸 (SerialListField)", () => {
  function Field(props: { quantity?: number; error?: string }) {
    const [text, setText] = useState("");
    return <SerialListField value={text} onChange={setText} {...props} />;
  }

  it("넣는 동안 넣은 수와 미확인으로 남는 수를 보이고, 겹치거나 넘치면 그 까닭으로 바꾼다", async () => {
    const ui = userEvent.setup();
    const { rerender } = render(<Field quantity={3} />);
    const field = screen.getByRole("textbox", { name: "시리얼 (한 줄에 하나)" });
    expect(field).toHaveAccessibleDescription("모르는 시리얼은 비워 두면 미확인으로 넣습니다");
    await ui.type(field, "A{Enter}B");
    expect(field).toHaveAccessibleDescription("시리얼 2 / 수량 3 · 1대는 미확인");
    expect(field).toBeValid();

    await ui.type(field, "{Enter}B");
    expect(field).toHaveAccessibleDescription("두 번 넣은 시리얼이 있습니다: B");
    expect(field).toBeInvalid();
    await ui.type(field, "2");
    expect(field).toHaveAccessibleDescription("시리얼 3 / 수량 3");
    await ui.type(field, "{Enter}C");
    expect(field).toHaveAccessibleDescription("시리얼이 수량보다 많습니다 (시리얼 4 / 수량 3)");

    rerender(<Field quantity={1204} />);
    expect(field).toHaveAccessibleDescription("시리얼 4 / 수량 1,204 · 1,200대는 미확인");
    rerender(<Field />);
    expect(field).toHaveAccessibleDescription("시리얼 4");
    rerender(<Field error="이미 등록된 시리얼입니다" />);
    expect(field).toHaveAccessibleDescription("이미 등록된 시리얼입니다");
    expect(field).toBeInvalid();
  });
});
