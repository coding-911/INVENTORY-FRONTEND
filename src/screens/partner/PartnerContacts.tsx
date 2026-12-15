import { zodResolver } from "@hookform/resolvers/zod";
import {
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
} from "@mui/material";
import { useMutation } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
import { ApiError } from "../../api/errors";
import { setFieldErrors } from "../common/forms";
import { WorkError } from "../common/work";
import { contactSchema, type ContactForm } from "./PartnerFormFields";
import { dialogClose } from "../common/dialog";

/** 담당자 표. actions가 있으면 줄마다 버튼 칸을 둔다. */
export function ContactTable({
  contacts,
  actions,
}: {
  contacts: (ContactForm & { key: string })[];
  actions?: (contact: ContactForm, index: number) => ReactNode;
}) {
  return (
    <TableContainer>
      <Table size="small" aria-label="담당자" sx={{ whiteSpace: "nowrap" }}>
        <TableHead>
          <TableRow>
            <TableCell>이름</TableCell>
            <TableCell>부서</TableCell>
            <TableCell>직책</TableCell>
            <TableCell>전화</TableCell>
            <TableCell>이메일</TableCell>
            {actions && <TableCell />}
          </TableRow>
        </TableHead>
        <TableBody>
          {contacts.map((contact, index) => (
            <TableRow key={contact.key}>
              <TableCell>
                {contact.name}
                {contact.isPrimary && (
                  <Chip size="small" label="주 담당자" color="primary" sx={{ ml: 1 }} />
                )}
              </TableCell>
              <TableCell>{contact.department}</TableCell>
              <TableCell>{contact.position}</TableCell>
              <TableCell>{contact.phone}</TableCell>
              <TableCell>{contact.email}</TableCell>
              {actions && <TableCell align="right">{actions(contact, index)}</TableCell>}
            </TableRow>
          ))}
          {contacts.length === 0 && (
            <TableRow>
              <TableCell colSpan={actions ? 6 : 5}>담당자가 없습니다.</TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/**
 * 담당자 추가·수정 대화상자. 여는 쪽이 formKey를 바꿔 열 때마다 칸을 새로 채운다. save가 끝나면
 * 닫고, 실패하면 서버의 칸별 오류를 칸에 붙인다. 오류로 끝난 뒤 닫으면 onClose에 true를 준다.
 */
export function ContactDialog({
  open,
  formKey,
  title,
  initial,
  save,
  onClose,
}: {
  open: boolean;
  formKey: number;
  title: string;
  initial: ContactForm;
  save: (values: ContactForm) => Promise<unknown>;
  onClose: (failed: boolean) => void;
}) {
  return (
    <ContactDialogForm
      key={formKey}
      open={open}
      title={title}
      initial={initial}
      save={save}
      onClose={onClose}
    />
  );
}

function ContactDialogForm({
  open,
  title,
  initial,
  save,
  onClose,
}: {
  open: boolean;
  title: string;
  initial: ContactForm;
  save: (values: ContactForm) => Promise<unknown>;
  onClose: (failed: boolean) => void;
}) {
  const form = useForm<ContactForm>({
    resolver: zodResolver(contactSchema),
    defaultValues: initial,
  });
  const run = useMutation({
    mutationFn: save,
    onSuccess: () => onClose(false),
    onError: (error) => setFieldErrors(form, error),
  });
  const conflict = run.error instanceof ApiError && run.error.code === "VERSION_CONFLICT";
  const { errors } = form.formState;
  const close = () => onClose(run.isError);
  const text = (name: Exclude<keyof ContactForm, "isPrimary">, label: string) => (
    <TextField
      label={label}
      autoComplete="off"
      {...form.register(name)}
      error={!!errors[name]}
      helperText={errors[name]?.message}
    />
  );

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty: form.formState.isDirty, pending: run.isPending })}
      fullWidth
      maxWidth="xs"
    >
      <form
        noValidate
        aria-label={title}
        onSubmit={(e) => void form.handleSubmit((values) => run.mutate(values))(e)}
      >
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {run.isError && <WorkError error={run.error} listFields={false} />}
            {text("name", "이름")}
            {text("department", "부서")}
            {text("position", "직책")}
            {text("phone", "전화")}
            {text("email", "이메일")}
            <Controller
              control={form.control}
              name="isPrimary"
              render={({ field }) => (
                <FormControlLabel
                  label="주 담당자"
                  control={
                    <Switch
                      checked={field.value}
                      onChange={(e) => field.onChange(e.target.checked)}
                      slotProps={{ input: { "aria-label": "주 담당자" } }}
                    />
                  }
                />
              )}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={close} disabled={run.isPending}>
            취소
          </Button>
          {conflict ? (
            <Button variant="contained" onClick={close}>
              최신 내용 다시 보기
            </Button>
          ) : (
            <Button type="submit" variant="contained" disabled={run.isPending}>
              저장
            </Button>
          )}
        </DialogActions>
      </form>
    </Dialog>
  );
}
