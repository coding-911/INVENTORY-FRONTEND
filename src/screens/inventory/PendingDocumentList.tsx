import { Button, TableCell, TextField } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useSearchParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { partnerKeys } from "../../api/invalidation";
import { DEFAULT_PAGE_SIZE, nextSearch, pageOf, useSearchText } from "../common/lists";
import { FilterBar, ListRow, ListTable } from "../common/ListTable";
import { FRESH_START } from "../common/trail";
import { PartnerPicker } from "../partner/PartnerPicker";
import { ProductPicker } from "../product/ProductPicker";
import { useProduct } from "../product/products";
import { ProjectPicker } from "../project/ProjectPicker";
import {
  projectLabel,
  tradeTypeLabel,
  useProject,
  useTradeDocumentList,
  type TradeRoute,
  type TradeType,
} from "../project/projects";

/** 주소에 담는 찾기 조건. "조건 지우기"는 이것만 지운다. */
const FILTERS = ["documentNo", "partnerId", "productId", "projectId"] as const;

/**
 * 처리할 문서 목록 (S-41 입고, S-60 출고, S-61 직납). 확정됐고 그 경로의 품목에 잔량이 남은 문서를 오래된 것부터 보여 준다. 문서번호·
 * 거래처·제품·프로젝트로 찾고 쪽을 넘긴다(조건은 주소에). 줄을 누르면 주소에 documentId가 붙어 그 문서의 입력칸이 열리고, 찾던 조건은
 * 남아 "다른 문서 고르기"로 돌아온다.
 */
export function PendingDocumentList({
  label,
  tradeType,
  route,
  empty,
}: {
  label: string;
  tradeType: TradeType[];
  /** 창고 경유 품목(입고·출고) 또는 직납 품목(직납)에 잔량이 남은 문서만. */
  route: TradeRoute;
  empty: string;
}) {
  const [search, setSearch] = useSearchParams();
  const { page, size } = pageOf(search);
  const documentNoParam = search.get("documentNo") ?? "";
  const partnerId = search.get("partnerId") || undefined;
  const productId = search.get("productId") || undefined;
  const projectId = search.get("projectId") || undefined;
  const documentNo = useSearchText("documentNo");
  const list = useTradeDocumentList({
    tradeType,
    status: ["CONFIRMED"],
    route,
    hasRemaining: true,
    documentNo: documentNoParam || undefined,
    partnerId,
    productId,
    projectId,
    page,
    size,
    sort: ["documentDate,asc"],
  });
  // 주소의 id로 고르기 칸에 보일 이름을 가져온다.
  const partner = useQuery({
    queryKey: partnerKeys.detail(partnerId ?? ""),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/partner/{id}", { params: { path: { id: partnerId! } } })),
    retry: false,
    enabled: !!partnerId,
  });
  const product = useProduct(productId ?? "", !!productId);
  const project = useProject(projectId ?? "");
  const update = (changes: Record<string, string | undefined>, keepPage = false) =>
    setSearch(
      nextSearch(search, keepPage ? changes : { ...documentNo.changes, ...changes }, keepPage),
      { replace: true },
    );
  const filtered = FILTERS.some((key) => search.get(key));
  const rows = list.data?.items ?? [];
  const pathOf = (id: string | undefined) => `?${nextSearch(search, { documentId: id }, true)}`;

  return (
    <>
      <FilterBar
        onSubmit={() => update({})}
        onClear={
          filtered
            ? () => update(Object.fromEntries(FILTERS.map((key) => [key, undefined])))
            : undefined
        }
      >
        <TextField
          label="문서번호"
          value={documentNo.text}
          onChange={(e) => documentNo.setText(e.target.value)}
        />
        <PartnerPicker
          label="거래처"
          preferRole={tradeType.includes("SALES") ? "CUSTOMER" : "SUPPLIER"}
          value={partnerId ? (partner.data ?? { id: partnerId }) : null}
          onChange={(p) => update({ partnerId: p?.id })}
        />
        <ProductPicker
          includeInactive
          value={productId ? (product.data ?? { id: productId }) : null}
          onChange={(p) => update({ productId: p?.id })}
        />
        <ProjectPicker
          anyStatus
          value={projectId ? (project.data ?? { id: projectId }) : null}
          onChange={(p) => update({ projectId: p?.id })}
        />
      </FilterBar>
      <ListTable
        label={label}
        columns={[
          { label: "문서번호", kind: "code" },
          { label: "구분" },
          { label: "거래처" },
          { label: "프로젝트" },
          { label: "문서일", kind: "date" },
        ]}
        query={list}
        rowCount={rows.length}
        emptyMark={false}
        empty={filtered ? `조건에 맞는 ${empty}` : empty}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page,
          size: size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {rows.map((doc) => (
          <ListRow key={doc.id} to={pathOf(doc.id)}>
            <TableCell>
              <Link to={pathOf(doc.id)}>{doc.documentNo || "(번호 없음)"}</Link>
            </TableCell>
            <TableCell>{tradeTypeLabel(doc.tradeType)}</TableCell>
            <TableCell>{doc.partner?.partnerName ?? ""}</TableCell>
            <TableCell>{projectLabel(doc.project)}</TableCell>
            <TableCell>{doc.documentDate}</TableCell>
          </ListRow>
        ))}
      </ListTable>
    </>
  );
}

/** 고른 문서를 두고 찾던 목록으로 돌아간다. 상세에서 열었어도 이제 다른 문서의 일이라 그 상세는 잊는다. */
export function OtherDocumentButton() {
  const { pathname } = useLocation();
  const [search] = useSearchParams();
  const rest = nextSearch(search, { documentId: undefined }, true);
  return (
    <Button
      component={Link}
      to={rest.size > 0 ? `${pathname}?${rest}` : pathname}
      state={FRESH_START}
    >
      다른 문서 고르기
    </Button>
  );
}
