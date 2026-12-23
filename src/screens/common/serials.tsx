import { TextField, type SxProps, type Theme } from "@mui/material";
import type { ComponentProps } from "react";
import { formatQuantity } from "./lists";

/** 시리얼 칸의 글자 → 시리얼들. 줄바꿈·쉼표·탭으로 나누고 빈 것은 뺀다(엑셀에서 붙여 넣어도 된다). */
export function serialsOf(text: string): string[] {
  return text
    .split(/[\n\t,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 두 번 넣은 시리얼 때문에 보낼 수 없는 까닭. 없으면 undefined. */
export function duplicateSerials(serials: string[]): string | undefined {
  const twice = [...new Set(serials.filter((s, i) => serials.indexOf(s) !== i))];
  if (!twice.length) return undefined;
  const more = twice.length - SHOWN;
  return `두 번 넣은 시리얼이 있습니다: ${twice.slice(0, SHOWN).join(", ")}${more > 0 ? ` 외 ${formatQuantity(more)}개` : ""}`;
}

const SHOWN = 5;

/** 시리얼 칸에서 보내기 전에 막을 것: 수량보다 많거나 같은 시리얼이 두 번. 폼의 검사(zod)와 칸의 안내가 함께 쓴다. */
export function serialProblem(serials: string[], quantity: number | undefined): string | undefined {
  if (quantity !== undefined && serials.length > quantity) {
    return `시리얼이 수량보다 많습니다 (시리얼 ${formatQuantity(serials.length)} / 수량 ${formatQuantity(quantity)})`;
  }
  return duplicateSerials(serials);
}

/**
 * 수량은 비우고 시리얼만 넣은 품목의 수량 칸 오류. 수량을 비운 품목은 보내지 않는 화면에서, 넣은 시리얼이 말없이 빠지지
 * 않게 한다.
 */
export const quantityMissing = (serials: string): string | undefined =>
  serialsOf(serials).length ? "시리얼만 넣었습니다. 수량을 넣거나 시리얼을 지워 주세요" : undefined;

type InputProps = Pick<ComponentProps<typeof TextField>, "inputRef" | "onBlur" | "name">;

/**
 * 시리얼을 한 줄에 하나씩 넣는 칸 (docs/screens/components.md). 넣는 동안 "시리얼 4 / 수량 5 · 1대는 미확인"과 두 번 넣은
 * 시리얼을 바로 보여, 보내기를 누르기 전에 빠뜨리거나 겹친 것을 알게 한다. quantity는 아직 정하지 않았으면 비운다.
 * react-hook-form에서는 Controller의 field를 그대로 편다(ref는 inputRef로 준다).
 */
export function SerialListField({
  value,
  onChange,
  quantity,
  label = "시리얼 (한 줄에 하나)",
  error,
  helperText,
  minRows = 2,
  sx,
  ...input
}: InputProps & {
  value: string;
  onChange: (text: string) => void;
  quantity?: number;
  label?: string;
  /** 폼의 검사·서버가 준 오류. 있으면 안내보다 먼저 보인다. */
  error?: string;
  /** 비어 있을 때의 안내. 기본은 "모르는 시리얼은 비워 두면 미확인으로 넣습니다". */
  helperText?: string;
  minRows?: number;
  sx?: SxProps<Theme>;
}) {
  const serials = serialsOf(value);
  const problem = error ?? serialProblem(serials, quantity);
  const unknown = quantity === undefined ? 0 : quantity - serials.length;
  const counted =
    quantity === undefined
      ? `시리얼 ${formatQuantity(serials.length)}`
      : `시리얼 ${formatQuantity(serials.length)} / 수량 ${formatQuantity(quantity)}${unknown > 0 ? ` · ${formatQuantity(unknown)}대는 미확인` : ""}`;
  return (
    <TextField
      {...input}
      label={label}
      multiline
      minRows={minRows}
      maxRows={12}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      error={!!problem}
      helperText={
        problem ??
        (serials.length ? counted : (helperText ?? "모르는 시리얼은 비워 두면 미확인으로 넣습니다"))
      }
      slotProps={{ htmlInput: { spellCheck: false, autoCapitalize: "off", autoComplete: "off" } }}
      sx={sx ?? { width: "100%", minWidth: 240, maxWidth: 640 }}
    />
  );
}
