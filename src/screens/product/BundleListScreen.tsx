import {
  Box,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  TableCell,
  TextField,
} from "@mui/material";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Can } from "../../auth/can";
import { StatusChip } from "../common/DetailList";
import { FilterBar, ListRow, ListTable } from "../common/ListTable";
import { clearedSearch, DEFAULT_PAGE_SIZE, hasFilters, nextSearch } from "../common/lists";
import { MASTER_HUB } from "../common/menu";
import { HubTabs, PageHeader } from "../common/PageHeader";
import {
  BUNDLE_NEW_PATH,
  bundlePath,
  componentsLabel,
  toBundleQuery,
  useBundleList,
  type BundleSortField,
} from "./bundles";
import { ProductPicker, type ProductChoice } from "./ProductPicker";

const COLUMNS: { label: string; sort?: BundleSortField }[] = [
  { label: "묶음 코드", sort: "bundleCode" },
  { label: "묶음명", sort: "bundleName" },
  { label: "구성품(세트당)" },
  { label: "상태" },
];

/**
 * S-23 구성 묶음 목록. 묶음 코드·이름과 들어간 제품으로 찾는다. 묶음 자체에는 재고가 없어 구성품을 펼쳐
 * 보인다. 검색 조건·페이지·정렬은 주소에 담는다(제품 조건은 id만, 고른 제품 이름은 화면에만 둔다).
 */
export function BundleListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toBundleQuery(search);
  const list = useBundleList(query);
  const [keyword, setKeyword] = useState(query.keyword ?? "");
  const [product, setProduct] = useState<ProductChoice | null>(null);
  const [sortField, sortDir] = (query.sort?.[0] ?? "bundleCode,asc").split(",");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  return (
    <Box>
      <PageHeader
        title="구성 묶음"
        actions={
          <Can need="MASTER_MANAGE">
            <Button variant="contained" component={Link} to={BUNDLE_NEW_PATH}>
              묶음 만들기
            </Button>
          </Can>
        }
      />
      <HubTabs hub={MASTER_HUB} />

      <FilterBar
        onSubmit={() => update({ keyword: keyword.trim() || undefined })}
        onClear={
          hasFilters(search)
            ? () => {
                setKeyword("");
                setProduct(null);
                setSearch(clearedSearch(search));
              }
            : undefined
        }
      >
        <TextField
          label="묶음 코드·묶음명"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <ProductPicker
          label="들어간 제품"
          includeInactive
          value={product ?? (query.productId ? { id: query.productId } : null)}
          onChange={(next) => {
            setProduct(next);
            update({ productId: next?.id });
          }}
        />
        <FormControl sx={{ minWidth: 140 }}>
          <InputLabel id="bundle-active-filter">상태</InputLabel>
          <Select
            labelId="bundle-active-filter"
            label="상태"
            value={query.isActive === undefined ? "" : String(query.isActive)}
            onChange={(e) => update({ isActive: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            <MenuItem value="true">사용</MenuItem>
            <MenuItem value="false">사용 중지</MenuItem>
          </Select>
        </FormControl>
      </FilterBar>

      <ListTable
        label="구성 묶음 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 구성 묶음이 없습니다."
        sort={{
          field: sortField,
          dir: sortDir === "desc" ? "desc" : "asc",
          onSort: (f) => {
            const dir = sortField === f && sortDir !== "desc" ? "desc" : "asc";
            update({ sort: `${f},${dir}` });
          },
        }}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((bundle) => (
          <ListRow key={bundle.id} to={bundlePath(bundle.id!)}>
            <TableCell>
              <Link to={bundlePath(bundle.id!)}>{bundle.bundleCode}</Link>
            </TableCell>
            <TableCell>{bundle.bundleName}</TableCell>
            <TableCell>{componentsLabel(bundle.components) || "구성품 없음"}</TableCell>
            <TableCell>
              <StatusChip
                label={bundle.isActive ? "사용" : "사용 중지"}
                tone={bundle.isActive ? "positive" : "neutral"}
              />
            </TableCell>
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}
