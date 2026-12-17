import type { FieldValues, Path, UseFormReturn } from "react-hook-form";
import { z } from "zod";
import { ApiError, type FieldError } from "../../api/errors";

// 비밀번호 규칙은 없고 빈 값만 막는다. 길이는 해시 한도인 UTF-8 72바이트까지 (API 명세서 1.9, #100).
const MAX_PASSWORD_BYTES = 72;
export const passwordSchema = z
  .string()
  .min(1, "비밀번호를 넣어 주세요")
  .refine((value) => new TextEncoder().encode(value).length <= MAX_PASSWORD_BYTES, {
    message: "비밀번호가 너무 깁니다 (영문 72자, 한글 24자까지)",
  });

// 이메일은 아이디@도메인.끝 (백엔드 EmailFormat과 같은 형식). 빈 값은 "없음"이다(API 명세서 1.9).
const EMAIL = /^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/;
export const emailSchema = z
  .string()
  .trim()
  .max(200, "200자까지 넣을 수 있습니다")
  .refine((v) => !v || EMAIL.test(v), "이메일 형식(아이디@도메인.끝)이 아닙니다");

/** setFieldErrors를 거친 오류 → 폼의 칸에 붙이지 못한 칸별 오류. WorkError가 이것만 나열한다. */
const leftOver = new WeakMap<object, FieldError[]>();

/**
 * 서버가 준 칸별 오류를 폼 칸에 붙인다. 서버와 폼의 칸 이름이 다르면 toField로 바꾼다(예: partnerId → partner, 줄 안의 칸은
 * 함수로). 붙일 칸이 없는 오류는 WorkError가 알림에 나열한다(까닭을 모른 채 "입력 내용을 확인해 주세요"만 남지 않게).
 */
export function setFieldErrors<T extends FieldValues>(
  form: UseFormReturn<T>,
  error: unknown,
  toField?: Record<string, Path<T>> | ((field: string) => Path<T> | undefined),
): void {
  if (!(error instanceof ApiError)) return;
  const left: FieldError[] = [];
  for (const e of error.fieldErrors) {
    const mapped = typeof toField === "function" ? toField(e.field) : toField?.[e.field];
    const values = form.getValues();
    // 줄 전체("lines")를 짚은 오류는 붙일 칸이 없다.
    const own = e.field in values && !Array.isArray(values[e.field]);
    const field = mapped ?? (own ? (e.field as Path<T>) : undefined);
    if (field) form.setError(field, { message: e.message });
    else left.push(e);
  }
  leftOver.set(error, left);
}

/** 칸 옆에 붙이지 못해 알림에 나열할 칸별 오류. setFieldErrors를 거치지 않은 오류면 undefined. */
export function unplacedErrors(error: unknown): FieldError[] | undefined {
  return typeof error === "object" && error !== null ? leftOver.get(error) : undefined;
}
