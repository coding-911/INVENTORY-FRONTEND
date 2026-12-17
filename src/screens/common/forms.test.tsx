import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { useForm, type Path } from "react-hook-form";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/errors";
import { emailSchema, passwordSchema, setFieldErrors, unplacedErrors } from "./forms";
import { WorkError } from "./work";

interface Values {
  name: string;
  partner: string;
  lines: { count: string }[];
}
type ToField = Record<string, Path<Values>> | ((field: string) => Path<Values> | undefined);

const invalid = (errors: Record<string, string>) =>
  new ApiError(
    400,
    "VALIDATION_FAILED",
    "입력 내용을 확인해 주세요",
    Object.entries(errors).map(([field, message]) => ({ field, message })),
  );

/** 보내면 서버가 error로 답하는 폼. */
function Form({ error, toField }: { error: unknown; toField?: ToField }) {
  const [failed, setFailed] = useState<unknown>(null);
  const form = useForm<Values>({
    defaultValues: { name: "", partner: "", lines: [{ count: "" }] },
  });
  const { errors } = form.formState;
  const fail = () => {
    setFieldErrors(form, error, toField);
    setFailed(error);
  };
  return (
    <form onSubmit={(e) => void form.handleSubmit(fail)(e)}>
      {failed !== null && <WorkError error={failed} />}
      <p data-testid="name">{errors.name?.message}</p>
      <p data-testid="partner">{errors.partner?.message}</p>
      <p data-testid="count">{errors.lines?.[0]?.count?.message}</p>
      <button>보내기</button>
    </form>
  );
}

/** 보내고 실패 알림과 거기 나열된 칸별 오류를 돌려준다. */
async function send(error: unknown, toField?: ToField) {
  render(<Form error={error} toField={toField} />);
  await userEvent.click(screen.getByRole("button", { name: "보내기" }));
  const alert = await screen.findByRole("alert");
  const listed = within(alert).queryAllByRole("listitem");
  return { alert, listed: listed.map((li) => li.textContent) };
}

describe("서버의 칸별 오류 (setFieldErrors)", () => {
  it("이름이 같은 칸과 이름을 바꿔 준 칸에 붙이고, 붙일 칸이 없는 것만 알림에 나열한다", async () => {
    const { alert, listed } = await send(
      invalid({
        name: "이미 있는 이름입니다",
        partnerId: "사용 중지한 거래처입니다",
        lines: "같은 제품이 두 번 있습니다",
        "lines[0].quantity": "재고보다 많습니다",
        projectId: "없는 프로젝트입니다",
      }),
      { partnerId: "partner" },
    );
    expect(screen.getByTestId("name")).toHaveTextContent("이미 있는 이름입니다");
    expect(screen.getByTestId("partner")).toHaveTextContent("사용 중지한 거래처입니다");
    expect(alert).toHaveTextContent(/^입력 내용을 확인해 주세요/);
    expect(listed).toEqual([
      "입력 칸: 같은 제품이 두 번 있습니다",
      "1번 줄: 재고보다 많습니다",
      "프로젝트: 없는 프로젝트입니다",
    ]);
  });

  it("줄 안의 칸은 함수로 붙이고, 다 붙였으면 알림에 나열하지 않는다", async () => {
    const { listed } = await send(invalid({ "lines[0].quantity": "재고보다 많습니다" }), (field) =>
      field === "lines[0].quantity" ? "lines.0.count" : undefined,
    );
    expect(screen.getByTestId("count")).toHaveTextContent("재고보다 많습니다");
    expect(listed).toEqual([]);
  });

  it("서버가 답한 오류가 아니거나 setFieldErrors를 거치지 않았으면 남긴 것을 모른다", async () => {
    const lost = new TypeError("Failed to fetch");
    await send(lost);
    expect(unplacedErrors(lost)).toBeUndefined();
    expect(unplacedErrors(invalid({ name: "이미 있는 이름입니다" }))).toBeUndefined();
    expect(unplacedErrors(null)).toBeUndefined();
  });
});

describe("같이 쓰는 칸의 검사", () => {
  const messageOf = (result: { error?: { issues: { message: string }[] } }) =>
    result.error?.issues[0]?.message;

  it("비밀번호는 비우지 않고 72바이트까지다", () => {
    expect(messageOf(passwordSchema.safeParse(""))).toBe("비밀번호를 넣어 주세요");
    for (const ok of ["a", "a".repeat(72), "가".repeat(24)]) {
      expect(passwordSchema.safeParse(ok).success).toBe(true);
    }
    for (const long of ["a".repeat(73), "가".repeat(25)]) {
      expect(messageOf(passwordSchema.safeParse(long))).toMatch(/너무 깁니다/);
    }
  });

  it("이메일은 비우거나 아이디@도메인.끝이고 앞뒤 공백은 뺀다", () => {
    expect(emailSchema.parse(" kim@example.co.kr ")).toBe("kim@example.co.kr");
    expect(emailSchema.parse("")).toBe("");
    for (const bad of ["kim", "kim@example", "kim@@a.kr", "k im@a.kr", "kim@a..kr"]) {
      expect(messageOf(emailSchema.safeParse(bad))).toMatch(/이메일 형식/);
    }
  });
});
