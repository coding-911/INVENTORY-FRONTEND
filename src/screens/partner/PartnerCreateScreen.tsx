import { zodResolver } from "@hookform/resolvers/zod";
import { Box, Button, Stack, Typography } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterPartnerCreate } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { setFieldErrors } from "../common/forms";
import { useLeaveGuard } from "../common/leave";
import { useNotice } from "../common/notice";
import { useKeepFocus } from "../common/useEditForm";
import { preventEnterSubmit, SubmitButton } from "../common/work";
import { ContactDialog, ContactTable } from "./PartnerContacts";
import {
  EMPTY_CONTACT,
  EMPTY_PARTNER,
  PartnerErrorAlert,
  PartnerFormFields,
  partnerSchema,
  toContactBody,
  type ContactForm,
  type PartnerForm,
} from "./PartnerFormFields";
import { PARTNERS_PATH } from "./partners";
import { PageHeader } from "../common/PageHeader";

type DraftContact = ContactForm & { key: string };

/**
 * S-27 거래처 등록. 구분·담당자를 함께 등록한다. 담당자는 이 화면에서 모아 두었다가 거래처와 한 번에
 * 보낸다. 주 담당자는 한 명이다. 등록하면 상세로 간다.
 */
export function PartnerCreateScreen() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const form = useForm<PartnerForm>({
    resolver: zodResolver(partnerSchema),
    defaultValues: EMPTY_PARTNER,
  });
  const [contacts, setContacts] = useState<DraftContact[]>([]);
  // 대상(고치는 담당자 순번, 새 담당자는 null)과 열림을 따로 둔다.
  const [target, setTarget] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const release = useLeaveGuard(form.formState.isDirty || contacts.length > 0);
  const notify = useNotice();

  const create = useMutation({
    mutationFn: async (values: PartnerForm) =>
      unwrap(
        await api.POST("/api/v1/partner", {
          body: {
            partnerName: values.partnerName,
            businessRegNo: values.businessRegNo || undefined,
            address: values.address || undefined,
            phone: values.phone || undefined,
            roles: values.roles,
            note: values.note || undefined,
            contacts: contacts.map(toContactBody),
          },
        }),
      ),
    onSuccess: async (partner) => {
      await afterPartnerCreate(queryClient);
      notify({ message: `${partner?.partnerName} 거래처를 등록했습니다` });
      release();
      void navigate(`${PARTNERS_PATH}/${partner?.id}`, { replace: true });
    },
    onError: (error) => setFieldErrors(form, error),
  });
  useKeepFocus(create.isPending);

  function edit(index: number | null) {
    setTarget(index);
    setFormKey((k) => k + 1);
    setOpen(true);
  }

  /** 주 담당자로 저장하면 다른 담당자의 주 담당자 표시를 뗀다. */
  async function saveContact(values: ContactForm) {
    setContacts((list) => {
      const others = values.isPrimary ? list.map((c) => ({ ...c, isPrimary: false })) : list;
      return target === null
        ? [...others, { ...values, key: crypto.randomUUID() }]
        : others.map((c, i) => (i === target ? { ...values, key: c.key } : c));
    });
  }

  return (
    <Box sx={{ maxWidth: 720 }}>
      <PageHeader back={{ to: PARTNERS_PATH, label: "거래처 목록" }} title="거래처 등록" />
      <Stack
        component="form"
        noValidate
        spacing={2}
        aria-label="거래처 등록"
        // 보내는 사이 담당자를 빼면 서버가 짚은 번호가 다른 담당자를 가리킨다.
        inert={create.isPending}
        onKeyDown={preventEnterSubmit}
        onSubmit={form.handleSubmit((values) => create.mutate(values), onInvalid)}
      >
        {create.isError && <PartnerErrorAlert error={create.error} />}
        <PartnerFormFields form={form} />

        <Stack direction="row" sx={{ alignItems: "center", pt: 2 }}>
          <Typography variant="h6" component="h2" sx={{ flexGrow: 1 }}>
            담당자
          </Typography>
          <Button onClick={() => edit(null)}>담당자 추가</Button>
        </Stack>
        <ContactTable
          contacts={contacts}
          actions={(contact, index) => (
            <>
              <Button size="small" onClick={() => edit(index)} aria-label={`${contact.name} 수정`}>
                수정
              </Button>
              <Button
                size="small"
                color="error"
                onClick={() => setContacts((list) => list.filter((_, i) => i !== index))}
                aria-label={`${contact.name} 빼기`}
              >
                빼기
              </Button>
            </>
          )}
        />

        <Stack direction="row" spacing={1}>
          <SubmitButton busy={create.isPending}>등록</SubmitButton>
          <Button component={Link} to={PARTNERS_PATH}>
            취소
          </Button>
        </Stack>
      </Stack>
      <ContactDialog
        open={open}
        formKey={formKey}
        title={target === null ? "담당자 추가" : "담당자 수정"}
        initial={target === null ? EMPTY_CONTACT : (contacts[target] ?? EMPTY_CONTACT)}
        save={saveContact}
        onClose={() => setOpen(false)}
      />
    </Box>
  );
}
