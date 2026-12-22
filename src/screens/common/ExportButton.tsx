import { Alert, Button, Stack } from "@mui/material";
import { useMutation } from "@tanstack/react-query";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import type { paths } from "../../api/schema";

/** 목록 내보내기 경로 (API 명세서 1.16). */
export type ExportPath = Extract<keyof paths, `${string}/export`>;
type ExportQuery<P extends ExportPath> = NonNullable<
  NonNullable<paths[P]["get"]>["parameters"]["query"]
>;

/**
 * 목록 내보내기(CSV) 버튼 (docs/screens/components.md). 목록 쿼리에서 쪽(page·size)만 빼고 그대로 보내(정렬 포함) 서버가 만든
 * 파일을 받는다. 파일 이름은 서버가 준 것(Content-Disposition), 없으면 fileName. 오류는 버튼 옆에 보인다.
 */
export function ExportButton<P extends ExportPath>({
  path,
  query,
  label = "내보내기(CSV)",
  fileName = "목록.csv",
  disabled,
}: {
  path: P;
  query: ExportQuery<P> & { page?: number; size?: number };
  label?: string;
  fileName?: string;
  disabled?: boolean;
}) {
  const download = useMutation({
    mutationFn: async () => {
      // 빈 값은 보내지 않는다.
      const all = { ...query, page: undefined, size: undefined };
      // 경로마다 쿼리 타입이 달라 제네릭으로는 openapi-fetch의 겹친 타입을 풀지 못한다. 타입은 위 props가 지킨다.
      const result = await api.GET(path as "/api/v1/inventory/stock/export", {
        params: { query: all as ExportQuery<"/api/v1/inventory/stock/export"> },
        parseAs: "blob",
      });
      if (!result.response.ok) unwrap({ error: result.error, response: result.response });
      const blob = result.data as unknown as Blob;
      save(blob, nameOf(result.response.headers.get("Content-Disposition")) ?? fileName);
    },
  });

  return (
    <Stack direction="row" sx={{ gap: 1, alignItems: "center", flexWrap: "wrap" }}>
      <Button
        variant="outlined"
        disabled={disabled || download.isPending}
        onClick={() => download.mutate()}
      >
        {download.isPending ? "내보내는 중…" : label}
      </Button>
      {download.isError && (
        <Alert severity="error" sx={{ py: 0 }} onClose={() => download.reset()}>
          {errorMessage(download.error)}
        </Alert>
      )}
    </Stack>
  );
}

/** Content-Disposition의 파일 이름. filename*(UTF-8)이 먼저다. */
function nameOf(disposition: string | null): string | undefined {
  if (!disposition) return undefined;
  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded.trim());
    } catch {
      // 잘못 인코딩된 이름은 아래 filename이나 기본 이름을 쓴다.
    }
  }
  return /filename\s*=\s*"?([^";]+)"?/i.exec(disposition)?.[1]?.trim() || undefined;
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // 내려받기가 시작된 뒤에 푼다.
  setTimeout(() => URL.revokeObjectURL(url));
}
