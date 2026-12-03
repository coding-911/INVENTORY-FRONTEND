import type { FieldValues, Path, UseFormReturn } from "react-hook-form";
import { z } from "zod";
import { ApiError } from "../../api/errors";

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

/** 서버가 준 칸별 오류를 폼 칸에 붙인다. 붙일 칸이 없으면 false. */
export function setFieldErrors<T extends FieldValues>(
  form: UseFormReturn<T>,
  error: unknown,
): boolean {
  if (!(error instanceof ApiError)) {
    return false;
  }
  const known = error.fieldErrors.filter((e) => e.field in form.getValues());
  known.forEach((e) => form.setError(e.field as Path<T>, { message: e.message }));
  return known.length > 0;
}
