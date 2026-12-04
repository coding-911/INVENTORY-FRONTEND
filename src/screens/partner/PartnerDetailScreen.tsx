import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  Stack,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../../api/client";
import { ApiError, errorMessage, unwrap } from "../../api/errors";
import { afterPartnerChange, afterPartnerDelete, partnerKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { Can, useCan } from "../../auth/can";
import { setFieldErrors } from "../common/forms";
import { formatDateTime } from "../common/lists";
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
import { PARTNERS_PATH, usePartner, type Contact, type Partner } from "./partners";

type UpdateBody = components["schemas"]["PartnerUpdateRequest"];
type ContactUpdateBody = components["schemas"]["ContactUpdateRequest"];

/**
 * S-27 거래처 상세. 누구나 보고, PARTNER_MANAGE는 고치고 사용 중지·다시 사용하고 지우고 담당자를
 * 관리한다. 이 거래처가 고객사인 프로젝트와 이 거래처의 거래 문서를 보여 준다(B7).
 */
export function PartnerDetailScreen() {
  const { id = "" } = useParams();
  const partner = usePartner(id);

  if (partner.isPending) {
    return <CircularProgress />;
  }
  if (partner.isError) {
    return (
      <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
        <Alert severity="error">
          {partner.error instanceof ApiError && partner.error.status === 404
            ? "없거나 삭제된 거래처입니다."
            : errorMessage(partner.error)}
        </Alert>
        <Button component={Link} to={PARTNERS_PATH}>
          거래처 목록
        </Button>
      </Stack>
    );
  }
  return <PartnerDetail partner={partner.data} />;
}

function PartnerDetail({ partner }: { partner: Partner }) {
  return (
    <Box sx={{ maxWidth: 720 }}>
      <Button component={Link} to={PARTNERS_PATH} sx={{ mb: 1 }}>
        ← 거래처 목록
      </Button>
      <Typography variant="h5" component="h1">
        {partner.partnerName}
      </Typography>
      <Stack direction="row" spacing={1} sx={{ my: 1, alignItems: "center" }}>
        <Chip
          size="small"
          label={partner.isActive ? "사용" : "사용 중지"}
          color={partner.isActive ? "success" : "default"}
        />
        <Typography variant="body2" color="text.secondary">
          등록 {formatDateTime(partner.createdAt)} · 마지막 수정 {formatDateTime(partner.updatedAt)}
        </Typography>
      </Stack>
      <EditForm partner={partner} />
      <Divider sx={{ my: 4 }} />
      <ContactsSection partner={partner} />
      <Divider sx={{ my: 4 }} />
      <PartnerLinks partnerId={partner.id!} />
      <Can need="PARTNER_MANAGE">
        <Divider sx={{ my: 4 }} />
        <ActivationSection partner={partner} />
        <Divider sx={{ my: 4 }} />
        <DeleteSection partner={partner} />
      </Can>
    </Box>
  );
}

/** 거래처 수정. 바꾼 칸만 보낸다. 구분은 통째로 보낸다. PARTNER_MANAGE가 없으면 보기만 한다. */
function EditForm({ partner }: { partner: Partner }) {
  const queryClient = useQueryClient();
  const canManage = useCan("PARTNER_MANAGE");
  const original = useMemo(() => toPartnerForm(partner), [partner]);
  const form = useForm<PartnerForm>({ resolver: zodResolver(partnerSchema), values: original });
  const update = useMutation({
    mutationFn: async (values: PartnerForm) =>
      unwrap(
        await api.PATCH("/api/v1/partner/{id}", {
          params: { path: { id: partner.id! } },
          body: changedFields(original, values, partner.version!),
        }),
      ),
    onSuccess: async () => {
      await afterPartnerChange(queryClient, partner.id!);
    },
    onError: (error) => setFieldErrors(form, error),
  });
  const conflict = update.error instanceof ApiError && update.error.code === "VERSION_CONFLICT";
  const { isDirty } = form.formState;

  async function reload() {
    update.reset();
    await queryClient.invalidateQueries({ queryKey: partnerKeys.detail(partner.id!) });
  }

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label="거래처 정보"
      onSubmit={form.handleSubmit((values) => update.mutate(values))}
    >
      {update.isSuccess && !isDirty && <Alert severity="success">저장했습니다.</Alert>}
      {update.isError && (
        <PartnerErrorAlert
          error={update.error}
          action={
            conflict && (
              <Button color="inherit" size="small" onClick={() => void reload()}>
                최신 내용 다시 보기
              </Button>
            )
          }
        />
      )}
      <PartnerFormFields form={form} readOnly={!canManage} />
      {canManage && (
        <Button type="submit" variant="contained" disabled={update.isPending || !isDirty}>
          저장
        </Button>
      )}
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

  /** 실패해도 최신 내용을 다시 받는다. 다른 사람이 먼저 고쳤으면 다시 열 때 새 내용으로 고친다. */
  async function call<T>(request: Promise<T>): Promise<T> {
    try {
      return await request;
    } finally {
      await afterPartnerChange(queryClient, id);
    }
  }

  async function save(values: ContactForm) {
    if (target === null) {
      return call(
        api
          .POST("/api/v1/partner/{id}/contact", {
            params: { path: { id } },
            body: toContactBody(values),
          })
          .then(unwrap),
      );
    }
    return call(
      api
        .PATCH("/api/v1/partner/contact/{id}", {
          params: { path: { id: target.id! } },
          body: changedContactFields(toContactForm(target), values, target.version!),
        })
        .then(unwrap),
    );
  }

  const remove = useMutation({
    mutationFn: async (contact: Contact) =>
      call(
        api
          .DELETE("/api/v1/partner/contact/{id}", {
            params: { path: { id: contact.id! } },
            body: { version: contact.version! },
          })
          .then(unwrap),
      ),
    onSuccess: () => setRemoveOpen(false),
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
        onClose={() => setEditOpen(false)}
      />
      <Dialog open={removeOpen} onClose={() => setRemoveOpen(false)}>
        <DialogTitle>{`${removeTarget?.name ?? ""} 삭제`}</DialogTitle>
        <DialogContent>
          {remove.isError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {errorMessage(remove.error)}
            </Alert>
          )}
          <DialogContentText>담당자를 지웁니다. 되돌릴 수 없습니다.</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRemoveOpen(false)}>취소</Button>
          <Button
            color="error"
            onClick={() => removeTarget && remove.mutate(removeTarget)}
            disabled={remove.isPending}
          >
            지우기
          </Button>
        </DialogActions>
      </Dialog>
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

/** 사용 중지·다시 사용 (PARTNER_MANAGE, 거래처 수정의 isActive). 사용 중지한 거래처는 새 거래에서 고를 수 없다. */
function ActivationSection({ partner }: { partner: Partner }) {
  const queryClient = useQueryClient();
  const id = partner.id!;
  // 동작은 열 때 정한다. 성공해 상태가 바뀌어도 닫히는 동안 문구가 바뀌지 않게.
  const [activate, setActivate] = useState(false);
  const [open, setOpen] = useState(false);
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
      setOpen(false);
    },
  });
  const verb = partner.isActive ? "사용 중지" : "다시 사용";
  const dialogVerb = activate ? "다시 사용" : "사용 중지";

  function start() {
    run.reset();
    setActivate(!partner.isActive);
    setOpen(true);
  }

  return (
    <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
      <Typography variant="h6" component="h2">
        사용 여부
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {partner.isActive
          ? "더 거래하지 않는 곳은 사용 중지합니다."
          : "사용 중지된 거래처는 새 거래에서 고를 수 없습니다. 목록과 기록에는 보입니다."}
      </Typography>
      <Button variant="outlined" onClick={start} aria-label={`${partner.partnerName} ${verb}`}>
        {verb}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)}>
        <DialogTitle>{`${partner.partnerName} ${dialogVerb}`}</DialogTitle>
        <DialogContent>
          {run.isError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {errorMessage(run.error)}
            </Alert>
          )}
          <DialogContentText>
            {activate
              ? "새 거래에서 이 거래처를 다시 고를 수 있습니다."
              : "새 거래에서 이 거래처를 고를 수 없게 됩니다. 지난 기록과 목록에는 그대로 보입니다."}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>취소</Button>
          <Button variant="contained" onClick={() => run.mutate()} disabled={run.isPending}>
            {dialogVerb}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

/** 거래처 삭제 (PARTNER_MANAGE). 이력이 있으면 서버가 막고(PARTNER_HAS_HISTORY) 사용 중지를 안내한다. */
function DeleteSection({ partner }: { partner: Partner }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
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
      void navigate(PARTNERS_PATH, { replace: true });
    },
    onSettled: () => setOpen(false),
  });

  return (
    <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
      <Typography variant="h6" component="h2">
        거래처 삭제
      </Typography>
      {remove.isError && <Alert severity="error">{errorMessage(remove.error)}</Alert>}
      <Typography variant="body2" color="text.secondary">
        지운 거래처는 되살릴 수 없습니다. 거래·위치 등 이력이 있으면 지울 수 없으니 사용 중지하세요.
      </Typography>
      <Button
        color="error"
        variant="outlined"
        onClick={() => setOpen(true)}
        aria-label={`${partner.partnerName} 삭제`}
      >
        삭제
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)}>
        <DialogTitle>{`${partner.partnerName} 삭제`}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            거래처와 담당자를 지웁니다. 되돌릴 수 없고, 같은 사업자등록번호는 다시 쓸 수 없습니다.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>취소</Button>
          <Button color="error" onClick={() => remove.mutate()} disabled={remove.isPending}>
            지우기
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
