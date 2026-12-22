import { zodResolver } from "@hookform/resolvers/zod";
import { Box, Button, Divider, Stack, Typography } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterPartnerChange, afterPartnerDelete, partnerKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { Can, useCan } from "../../auth/can";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { onInvalid } from "../common/focus";
import { setFieldErrors } from "../common/forms";
import { useLeaveGuard } from "../common/leave";
import { formatDateTime } from "../common/lists";
import { useNotice } from "../common/notice";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { useEditForm, useKeepFocus } from "../common/useEditForm";
import { preventEnterSubmit, SaveButton } from "../common/work";
import { useLeaveDeleted } from "../common/trail";
import { ContactDialog, ContactTable } from "./PartnerContacts";
import { PartnerLinks } from "../project/PartnerLinks";
import {
  EMPTY_CONTACT,
  PartnerErrorAlert,
  PartnerFormFields,
  partnerSchema,
  toContactBody,
  toContactForm,
  toPartnerForm,
  type ContactForm,
  type PartnerForm,
} from "./PartnerFormFields";
import { PartnerEquipment } from "./PartnerEquipment";
import {
  formatBizNo,
  PARTNERS_PATH,
  roleLabels,
  usePartner,
  type Contact,
  type Partner,
} from "./partners";

type UpdateBody = components["schemas"]["PartnerUpdateRequest"];
type ContactUpdateBody = components["schemas"]["ContactUpdateRequest"];

/**
 * S-27 거래처 상세. 누구나 보고, PARTNER_MANAGE는 고치고 사용 중지·다시 사용하고 지우고 담당자를
 * 관리한다(권한이 없으면 정보를 입력 칸 대신 상세 칸으로 보인다). 이 거래처가 고객사인 프로젝트와 이 거래처의 거래
 * 문서(B7), 이 거래처에 납품한 장비를 보여 준다.
 */
export function PartnerDetailScreen() {
  const { id = "" } = useParams();
  const partner = usePartner(id);
  return (
    <QueryState
      query={partner}
      notFound="없거나 삭제된 거래처입니다."
      back={{ to: PARTNERS_PATH, label: "거래처 목록" }}
    >
      {(data) => <PartnerDetail key={data.id} partner={data} />}
    </QueryState>
  );
}

function PartnerDetail({ partner }: { partner: Partner }) {
  const [dialog, setDialog] = useState<"activation" | "delete">();
  const [dialogKey, setDialogKey] = useState(0);
  const verb = partner.isActive ? "사용 중지" : "다시 사용";
  const canManage = useCan("PARTNER_MANAGE");

  function start(next: "activation" | "delete") {
    setDialogKey((k) => k + 1);
    setDialog(next);
  }

  return (
    <Box>
      <PageHeader
        back={{ to: PARTNERS_PATH, label: "거래처 목록" }}
        title={partner.partnerName ?? ""}
        status={
          <StatusChip
            label={partner.isActive ? "사용" : "사용 중지"}
            tone={partner.isActive ? "positive" : "neutral"}
          />
        }
        meta={
          <>
            등록한 때 {formatDateTime(partner.createdAt)} · 마지막 수정{" "}
            {formatDateTime(partner.updatedAt)}
            {canManage && partner.hasHistory && (
              <>
                <br />
                처리·문서 기록이 있는 거래처는 지울 수 없습니다. 더 쓰지 않으면 사용 중지하세요.
              </>
            )}
          </>
        }
        actions={
          <Can need="PARTNER_MANAGE">
            <Button
              variant="outlined"
              aria-label={`${partner.partnerName} ${verb}`}
              onClick={() => start("activation")}
            >
              {verb}
            </Button>
            {!partner.hasHistory && (
              <Button
                color="error"
                variant="outlined"
                aria-label={`${partner.partnerName} 삭제`}
                onClick={() => start("delete")}
              >
                삭제
              </Button>
            )}
          </Can>
        }
      />
      {/* 폼만 720 칸에 둔다. 아래 표(담당자·프로젝트·거래 문서·장비)는 본문 폭을 써서 뒤 열이 옆으로 밀리지 않게 한다. */}
      <Box sx={{ maxWidth: 720 }}>
        <Can need="PARTNER_MANAGE" otherwise={<PartnerInfo partner={partner} />}>
          <EditForm partner={partner} />
        </Can>
      </Box>
      <Divider sx={{ my: 4 }} />
      <ContactsSection partner={partner} />
      <Divider sx={{ my: 4 }} />
      <PartnerLinks partnerId={partner.id!} />
      <Divider sx={{ my: 4 }} />
      <PartnerEquipment
        partnerId={partner.id!}
        customer={(partner.roles ?? []).includes("CUSTOMER")}
      />

      <ActivationDialog
        key={`activation-${dialogKey}`}
        partner={partner}
        open={dialog === "activation"}
        onClose={() => setDialog(undefined)}
      />
      <DeleteDialog
        key={`delete-${dialogKey}`}
        partner={partner}
        open={dialog === "delete"}
        onClose={() => setDialog(undefined)}
      />
    </Box>
  );
}

/** 거래처 정보 보기(PARTNER_MANAGE 없는 사람). 고칠 수 없는 값을 흐린 입력 칸으로 두지 않는다. */
function PartnerInfo({ partner }: { partner: Partner }) {
  return (
    <DetailList label="거래처 정보">
      <DetailItem label="거래처명">{partner.partnerName}</DetailItem>
      <DetailItem label="사업자등록번호">{formatBizNo(partner.businessRegNo)}</DetailItem>
      <DetailItem label="구분">{roleLabels(partner.roles)}</DetailItem>
      <DetailItem label="대표 번호">{partner.phone}</DetailItem>
      <DetailItem label="주소" wide>
        {partner.address}
      </DetailItem>
      {partner.note && (
        <DetailItem label="비고" wide>
          <Box component="span" sx={{ whiteSpace: "pre-wrap" }}>
            {partner.note}
          </Box>
        </DetailItem>
      )}
    </DetailList>
  );
}

/** 거래처 수정(PARTNER_MANAGE). 바꾼 칸만 보낸다. 구분은 통째로 보낸다. */
function EditForm({ partner }: { partner: Partner }) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const edit = useEditForm({
    latest: partner,
    toForm: toPartnerForm,
    resolver: () => zodResolver(partnerSchema),
    queryKey: partnerKeys.detail(partner.id!),
  });
  const { form, original } = edit;
  const update = useMutation({
    mutationFn: async (values: PartnerForm) =>
      unwrap(
        await api.PATCH("/api/v1/partner/{id}", {
          params: { path: { id: partner.id! } },
          body: changedFields(original, values, edit.version),
        }),
      ),
    onSuccess: (saved) => {
      edit.refill(saved);
      notify({ message: `${saved.partnerName} 거래처를 저장했습니다` });
      void afterPartnerChange(queryClient, partner.id!);
    },
    onError: (error) => setFieldErrors(form, error),
  });
  useKeepFocus(update.isPending);
  const { isDirty } = form.formState;
  useLeaveGuard(isDirty);

  async function reload() {
    if (await edit.reload()) update.reset();
  }

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label="거래처 정보"
      inert={update.isPending}
      onKeyDown={preventEnterSubmit}
      onSubmit={form.handleSubmit((values) => update.mutate(values), onInvalid)}
    >
      {update.isError && <PartnerErrorAlert error={update.error} />}
      <PartnerFormFields form={form} />
      <SaveButton
        busy={update.isPending}
        disabled={!isDirty}
        error={update.error}
        onReload={() => void reload()}
      >
        저장
      </SaveButton>
    </Stack>
  );
}

const TEXT_FIELDS = ["partnerName", "businessRegNo", "address", "phone", "note"] as const;

/** 바꾼 칸만 담은 요청 본문. 비운 선택 칸은 빈 문자열로 보내 서버가 비운다(API 명세서 1.9). */
function changedFields(original: PartnerForm, values: PartnerForm, version: number): UpdateBody {
  const body: UpdateBody = { version };
  for (const key of TEXT_FIELDS) {
    if (values[key] !== original[key]) body[key] = values[key];
  }
  if ([...values.roles].sort().join() !== [...original.roles].sort().join()) {
    body.roles = values.roles;
  }
  return body;
}

/**
 * 담당자 목록과 추가·수정·삭제 (PARTNER_MANAGE). 주 담당자로 저장하면 서버가 다른 담당자의 주
 * 담당자 표시를 뗀다.
 */
function ContactsSection({ partner }: { partner: Partner }) {
  const queryClient = useQueryClient();
  const canManage = useCan("PARTNER_MANAGE");
  const id = partner.id!;
  const contacts = partner.contacts ?? [];
  // 대상과 열림을 따로 둔다(닫히는 동안 내용이 비지 않게). 새 담당자는 null.
  const [target, setTarget] = useState<Contact | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [removeTarget, setRemoveTarget] = useState<Contact | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);

  const notify = useNotice();
  const refresh = () => void afterPartnerChange(queryClient, id);

  async function save(values: ContactForm) {
    unwrap(
      target === null
        ? await api.POST("/api/v1/partner/{id}/contact", {
            params: { path: { id } },
            body: toContactBody(values),
          })
        : await api.PATCH("/api/v1/partner/contact/{id}", {
            params: { path: { id: target.id! } },
            body: changedContactFields(toContactForm(target), values, target.version!),
          }),
    );
    await afterPartnerChange(queryClient, id);
    notify({
      message: `${values.name} 담당자를 ${target === null ? "추가" : "저장"}했습니다`,
    });
  }

  // 연 때의 담당자(removeTarget)를 받아 그 version을 보낸다.
  const remove = useMutation({
    mutationFn: async (contact: Contact) =>
      unwrap(
        await api.DELETE("/api/v1/partner/contact/{id}", {
          params: { path: { id: contact.id! } },
          body: { version: contact.version! },
        }),
      ),
    onSuccess: async (_, contact) => {
      await afterPartnerChange(queryClient, id);
      notify({ message: `${contact.name} 담당자를 삭제했습니다` });
      setRemoveOpen(false);
    },
  });

  function edit(contact: Contact | null) {
    setTarget(contact);
    setFormKey((k) => k + 1);
    setEditOpen(true);
  }

  function startRemove(contact: Contact) {
    remove.reset();
    setRemoveTarget(contact);
    setRemoveOpen(true);
  }

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: "center" }}>
        <Typography variant="h6" component="h2" sx={{ flexGrow: 1 }}>
          담당자
        </Typography>
        {canManage && <Button onClick={() => edit(null)}>담당자 추가</Button>}
      </Stack>
      <ContactTable
        contacts={contacts.map((c) => ({ ...toContactForm(c), key: c.id! }))}
        actions={
          canManage
            ? (contact, index) => (
                <>
                  <Button
                    size="small"
                    onClick={() => edit(contacts[index]!)}
                    aria-label={`${contact.name} 수정`}
                  >
                    수정
                  </Button>
                  <Button
                    size="small"
                    color="error"
                    onClick={() => startRemove(contacts[index]!)}
                    aria-label={`${contact.name} 삭제`}
                  >
                    삭제
                  </Button>
                </>
              )
            : undefined
        }
      />
      <ContactDialog
        open={editOpen}
        formKey={formKey}
        title={target === null ? "담당자 추가" : "담당자 수정"}
        initial={target === null ? EMPTY_CONTACT : toContactForm(target)}
        save={save}
        onClose={(failed) => {
          setEditOpen(false);
          // 오류로 끝났어도 저장됐거나 다른 사람이 먼저 고쳤을 수 있어 다시 읽는다. 다시 열면 새 내용으로 고친다.
          if (failed) refresh();
        }}
      />
      <ConfirmDialog
        open={removeOpen}
        title={`${removeTarget?.name ?? ""} 삭제`}
        confirmLabel="삭제"
        destructive
        pending={remove.isPending}
        error={remove.error}
        onConfirm={() => removeTarget && remove.mutate(removeTarget)}
        onClose={() => {
          setRemoveOpen(false);
          // 오류로 끝났어도 지워졌을 수 있어 이 화면을 다시 읽는다.
          if (remove.isError) refresh();
        }}
      >
        <Typography>담당자를 지웁니다. 되돌릴 수 없습니다.</Typography>
      </ConfirmDialog>
    </Stack>
  );
}

const CONTACT_FIELDS = ["name", "department", "position", "phone", "email", "isPrimary"] as const;

function changedContactFields(
  original: ContactForm,
  values: ContactForm,
  version: number,
): ContactUpdateBody {
  const body: Record<string, unknown> = { version };
  for (const key of CONTACT_FIELDS) {
    if (values[key] !== original[key]) body[key] = values[key];
  }
  return body as ContactUpdateBody;
}

/**
 * 사용 중지·다시 사용 (PARTNER_MANAGE, 거래처 수정의 isActive). 동작과 보낼 version은 열 때 정한다(key로 새로 만든다).
 * 사용 중지한 거래처는 새 거래에서 고를 수 없다.
 */
function ActivationDialog({
  partner: latest,
  open,
  onClose,
}: {
  partner: Partner;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [partner] = useState(latest);
  const id = partner.id!;
  const activate = !partner.isActive;
  const notify = useNotice();
  const run = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH("/api/v1/partner/{id}", {
          params: { path: { id } },
          body: { version: partner.version!, isActive: activate },
        }),
      ),
    onSuccess: async () => {
      await afterPartnerChange(queryClient, id);
      notify({
        message: activate
          ? `${partner.partnerName} 거래처를 다시 사용합니다`
          : `${partner.partnerName} 거래처를 사용 중지했습니다`,
      });
      onClose();
    },
  });
  const verb = activate ? "다시 사용" : "사용 중지";

  return (
    <ConfirmDialog
      open={open}
      title={`${partner.partnerName} ${verb}`}
      confirmLabel={verb}
      pending={run.isPending}
      error={run.error}
      onConfirm={() => run.mutate()}
      onClose={() => {
        onClose();
        // 오류로 끝났어도 반영됐을 수 있어 이 화면을 다시 읽는다.
        if (run.isError) void afterPartnerChange(queryClient, id);
      }}
    >
      <Typography>
        {activate
          ? "새 거래에서 이 거래처를 다시 고를 수 있습니다."
          : "새 거래에서 이 거래처를 고를 수 없게 됩니다. 지난 기록과 목록에는 그대로 보입니다."}
      </Typography>
    </ConfirmDialog>
  );
}

/**
 * 거래처 삭제 (PARTNER_MANAGE). 이력이 있으면 서버가 막고(PARTNER_HAS_HISTORY) 사용 중지를 안내한다. 연 때의 version을
 * 보낸다(key로 새로 만든다).
 */
function DeleteDialog({
  partner: latest,
  open,
  onClose,
}: {
  partner: Partner;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [partner] = useState(latest);
  const leave = useLeaveDeleted(PARTNERS_PATH);
  const release = useLeaveGuard(false);
  const notify = useNotice();
  const remove = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.DELETE("/api/v1/partner/{id}", {
          params: { path: { id: partner.id! } },
          body: { version: partner.version! },
        }),
      ),
    onSuccess: async () => {
      await afterPartnerDelete(queryClient, partner.id!);
      notify({ message: `${partner.partnerName} 거래처를 삭제했습니다` });
      release();
      leave();
    },
  });

  return (
    <ConfirmDialog
      open={open}
      title={`${partner.partnerName} 삭제`}
      confirmLabel="삭제"
      destructive
      pending={remove.isPending}
      error={remove.error}
      onConfirm={() => remove.mutate()}
      onClose={() => {
        onClose();
        // 지워졌으면 다시 읽은 상세가 없는 거래처로 보인다.
        if (remove.isError) void afterPartnerChange(queryClient, partner.id!);
      }}
    >
      <Typography>
        거래처와 담당자를 지웁니다. 되돌릴 수 없고, 같은 사업자등록번호는 다시 쓸 수 없습니다.
        거래·위치 등 이력이 있으면 지울 수 없으니 사용 중지하세요.
      </Typography>
    </ConfirmDialog>
  );
}
