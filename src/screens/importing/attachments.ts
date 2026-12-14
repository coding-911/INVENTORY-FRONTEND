import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { attachmentKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";

export type Attachment = components["schemas"]["AttachmentResponse"];
export type AttachmentTargetType = NonNullable<components["schemas"]["AttachmentTarget"]["type"]>;

/** 상세 화면 안의 목록이라 한 번에 20개씩 본다(API 명세서 1.15, 올린 순서). */
export const ATTACHMENT_PAGE_SIZE = 20;

/** 서버와 같은 한도(#104). 미리 막고 최종 검사는 서버. */
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const ATTACHMENT_ACCEPT = ".pdf,.jpg,.jpeg,.png";
export const MAX_ATTACHMENT_NAME = 300;
export const MAX_ATTACHMENT_NOTE = 1000;
const ALLOWED_EXTENSIONS = ["pdf", "jpg", "jpeg", "png"];

/** 한 대상(거래 문서)의 첨부 한 쪽. */
/**
 * 첨부 파일 주소. 세션 쿠키로 서버가 권한(COST_VIEW)을 확인하고 파일을 스트림으로 보낸다. 받아서 메모리에 담지 않고
 * 브라우저가 직접 연다(20MB까지, 서버의 보안 헤더가 그대로 적용된다).
 */
export function attachmentContentPath(id: string, download = false) {
  return `/api/v1/importing/attachment/${id}/content${download ? "?disposition=attachment" : ""}`;
}

/**
 * 열기·내려받기 전에 HEAD로 열 수 있는지 본다. 안 되면(세션 끊김·뗀 첨부·파일 없음) 같은 주소를 GET해 서버 오류를 ApiError로
 * 던진다(401이면 queryClient가 로그인 화면으로 보낸다). 새 창이나 내려받기에 오류 JSON이 그대로 뜨지 않게 하려는 것이다.
 */
export async function checkAttachment(id: string): Promise<void> {
  const head = await fetch(`${window.location.origin}${attachmentContentPath(id)}`, {
    method: "HEAD",
  });
  if (head.ok) return;
  const result = await api.GET("/api/v1/importing/attachment/{id}/content", {
    params: { path: { id } },
    parseAs: "stream",
  });
  if (result.response.ok) {
    // HEAD와 GET 사이에 고쳐졌으면 열 수 있다. 받기 시작한 내용은 버린다.
    await (result.data as ReadableStream | undefined)?.cancel();
    return;
  }
  unwrap(result as never);
}

export function useAttachments(targetType: AttachmentTargetType, targetId: string, page: number) {
  return useQuery({
    queryKey: attachmentKeys.list(targetId, { page }),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/importing/attachment", {
          params: { query: { targetType, targetId, page, size: ATTACHMENT_PAGE_SIZE } },
        }),
      ),
    placeholderData: keepPreviousData,
  });
}

/** 고른 파일이 올릴 수 있는 것인지. 안 되면 화면 문구. */
export function fileProblem(file: File): string | undefined {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!ALLOWED_EXTENSIONS.includes(extension)) return "PDF·JPG·PNG 파일만 올릴 수 있습니다";
  if (file.size === 0) return "빈 파일은 올릴 수 없습니다";
  if (file.size > MAX_ATTACHMENT_BYTES) return "파일은 20MB까지 올릴 수 있습니다";
  if (file.name.length > MAX_ATTACHMENT_NAME)
    return `파일 이름은 ${MAX_ATTACHMENT_NAME}자까지 쓸 수 있습니다`;
  return undefined;
}

/** 같은 내용 경고(FILE_DUPLICATE)에 든, 이미 같은 내용이 붙어 있는 첨부. */
export interface DuplicateAttachment {
  id: string;
  originalName: string;
  target: { id: string; label: string };
}

/** CONFIRMATION_REQUIRED 오류에서 같은 내용 경고를 꺼낸다. 다른 오류면 undefined. */
export function duplicatesOf(error: unknown): DuplicateAttachment[] | undefined {
  if (!(error instanceof ApiError) || error.code !== "CONFIRMATION_REQUIRED") return undefined;
  const warnings = (
    error.details as { warnings?: { code?: string; attachments?: DuplicateAttachment[] }[] }
  )?.warnings;
  return warnings?.find((w) => w.code === "FILE_DUPLICATE")?.attachments;
}

/** 바이트 수를 KB·MB로. */
export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
