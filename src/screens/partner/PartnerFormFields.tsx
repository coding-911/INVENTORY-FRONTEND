import {
  Alert,
  Checkbox,
  FormControl,
  FormControlLabel,
  FormGroup,
  FormHelperText,
  FormLabel,
  TextField,
  type TextFieldProps,
} from "@mui/material";
import { Controller, type UseFormReturn } from "react-hook-form";
import { Link } from "react-router";
import { z } from "zod";
import { ApiError, errorMessage } from "../../api/errors";
import { emailSchema } from "../common/forms";
import { sentLineLabel, WorkError } from "../common/work";
import {
  formatBizNo,
  PARTNERS_PATH,
  ROLES,
  type Contact,
  type Partner,
  type PartnerRole,
} from "./partners";
import { FormGrid, SPAN_2, SPAN_ALL } from "../common/FormGrid";

const max = (n: number) => z.string().trim().max(n, `${n}자까지 넣을 수 있습니다`);

/** 백엔드 요청 검사와 같은 형식. 빈 값은 "없음"이다. */
const BIZ_NO = /^\d{3}-?\d{2}-?\d{5}$/;

/** 거래처 칸 (API "거래처 등록"). 선택 칸은 빈 문자열이 값 없음이다(API 명세서 1.9). */
export const partnerSchema = z.object({
  partnerName: max(200).min(1, "거래처명을 넣어 주세요"),
  businessRegNo: z
    .string()
    .trim()
    .refine((v) => !v || BIZ_NO.test(v), "숫자 10자리로 넣어 주세요 (하이픈은 있어도 됩니다)"),
  address: max(300),
  phone: max(50),
  roles: z.array(z.enum(["CUSTOMER", "SUPPLIER"])),
  note: z.string().trim(),
});
export type PartnerForm = z.infer<typeof partnerSchema>;

export const EMPTY_PARTNER: PartnerForm = {
  partnerName: "",
  businessRegNo: "",
  address: "",
  phone: "",
  roles: [],
  note: "",
};

export function toPartnerForm(partner: Partner): PartnerForm {
  return {
    partnerName: partner.partnerName ?? "",
    businessRegNo: formatBizNo(partner.businessRegNo),
    address: partner.address ?? "",
    phone: partner.phone ?? "",
    roles: [...(partner.roles ?? [])],
    note: partner.note ?? "",
  };
}

/** 담당자 칸 (API "담당자 추가"). */
export const contactSchema = z.object({
  name: max(100).min(1, "이름을 넣어 주세요"),
  department: max(100),
  position: max(100),
  phone: max(50),
  email: emailSchema,
  isPrimary: z.boolean(),
});
export type ContactForm = z.infer<typeof contactSchema>;

export const EMPTY_CONTACT: ContactForm = {
  name: "",
  department: "",
  position: "",
  phone: "",
  email: "",
  isPrimary: false,
};

/** 담당자 추가 본문. 빈 선택 칸은 보내지 않는다. */
export function toContactBody(values: ContactForm) {
  return {
    name: values.name,
    department: values.department || undefined,
    position: values.position || undefined,
    phone: values.phone || undefined,
    email: values.email || undefined,
    isPrimary: values.isPrimary,
  };
}

export function toContactForm(contact: Contact): ContactForm {
  return {
    name: contact.name ?? "",
    department: contact.department ?? "",
    position: contact.position ?? "",
    phone: contact.phone ?? "",
    email: contact.email ?? "",
    isPrimary: contact.isPrimary ?? false,
  };
}

const CONTACT_LABELS: Record<string, string> = {
  name: "이름",
  department: "부서",
  position: "직책",
  phone: "전화",
  email: "이메일",
  isPrimary: "주 담당자",
};

/** 칸에 붙이지 못한 서버 오류의 이름. 등록 화면이 함께 보낸 담당자는 몇 번째인지 보인다. */
function fieldLabel(field: string): string {
  const [, index, name] = /^contacts\[(\d+)](?:\.(\w+))?$/.exec(field) ?? [];
  if (!index) return sentLineLabel([], { contacts: "담당자", roles: "구분" })(field);
  return `${Number(index) + 1}번째 담당자 ${CONTACT_LABELS[name ?? ""] ?? ""}`.trim();
}

/**
 * 등록·수정 오류. 처리됐는지 알 수 없으면 그렇게 알린다(WorkError). 칸별 오류는 칸 옆에 보인다. 사업자등록번호가
 * 겹치면 기존 거래처로 가는 링크를 붙인다(삭제된 곳이면 없다).
 */
export function PartnerErrorAlert({ error }: { error: unknown }) {
  const existing =
    error instanceof ApiError && error.code === "PARTNER_BIZ_NO_DUPLICATE"
      ? (error.details as { id?: string; partnerName?: string } | undefined)
      : undefined;
  if (!existing?.id) return <WorkError error={error} fieldLabel={fieldLabel} />;
  return (
    <Alert severity="error">
      {errorMessage(error)}{" "}
      <Link to={`${PARTNERS_PATH}/${existing.id}`}>{existing.partnerName}</Link>
    </Alert>
  );
}

/** 거래처 칸들(등록·수정). 권한 없는 사람의 상세는 이 칸 대신 상세 칸으로 보인다(PartnerDetailScreen). */
export function PartnerFormFields({ form }: { form: UseFormReturn<PartnerForm> }) {
  const { errors } = form.formState;
  const text = (
    name: Exclude<keyof PartnerForm, "roles">,
    label: string,
    extra: { multiline?: boolean; helper?: string; sx?: TextFieldProps["sx"] } = {},
  ) => (
    <TextField
      label={label}
      required={name === "partnerName"}
      autoComplete="off"
      multiline={extra.multiline}
      sx={extra.sx}
      {...form.register(name)}
      error={!!errors[name]}
      helperText={errors[name]?.message ?? extra.helper}
    />
  );

  return (
    <FormGrid>
      {text("partnerName", "거래처명")}
      {text("businessRegNo", "사업자등록번호", {
        helper: "숫자 10자리. 해외 업체처럼 번호가 없으면 비워 둡니다",
      })}
      <Controller
        control={form.control}
        name="roles"
        render={({ field }) => (
          <FormControl component="fieldset">
            <FormLabel component="legend">구분</FormLabel>
            <FormGroup row>
              {ROLES.map((role) => (
                <FormControlLabel
                  key={role.value}
                  label={role.label}
                  control={
                    <Checkbox
                      checked={field.value.includes(role.value)}
                      onChange={(e) =>
                        field.onChange(
                          e.target.checked
                            ? [...field.value, role.value]
                            : field.value.filter((r: PartnerRole) => r !== role.value),
                        )
                      }
                    />
                  }
                />
              ))}
            </FormGroup>
            <FormHelperText>수리처·차입처처럼 둘 다 아니면 비워 둡니다</FormHelperText>
          </FormControl>
        )}
      />
      {text("address", "주소", { sx: SPAN_2 })}
      {text("phone", "대표 번호")}
      {text("note", "비고", { multiline: true, sx: SPAN_ALL })}
    </FormGrid>
  );
}
