import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControl,
  InputLabel,
  LinearProgress,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  TextField,
  Typography,
} from "@mui/material";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { Can } from "../../auth/can";
import { DEFAULT_PAGE_SIZE, formatDateTime, nextSearch, PAGE_SIZES } from "../common/lists";
import { useCategories } from "./categories";
import {
  PRODUCT_NEW_PATH,
  PRODUCTS_PATH,
  toListQuery,
  useProductList,
  type SortField,
} from "./products";

const COLUMNS: { label: string; sort?: SortField }[] = [
  { label: "Item Code", sort: "itemCode" },
  { label: "제품명", sort: "productName" },
  { label: "모델명", sort: "modelName" },
  { label: "제조사", sort: "manufacturer" },
  { label: "품목군" },
  { label: "단위" },
  { label: "시리얼 관리" },
  { label: "상태" },
  { label: "등록한 때", sort: "createdAt" },
];

/** S-20 제품 목록. 검색 조건·페이지·정렬은 주소에 담는다 (컨벤션 2절). 삭제된 제품은 나오지 않는다. */
export function ProductListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toListQuery(search);
  const list = useProductList(query);
  // 필터에는 사용 중지된 품목군도 둔다. 그 품목군의 제품도 찾을 수 있어야 한다.
  const categories = useCategories();
  const [keyword, setKeyword] = useState(query.keyword ?? "");
  const selectedCategories = query.categoryId ?? [];
  const [sortField, sortDir] = (query.sort?.[0] ?? "itemCode,asc").split(",");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function submitKeyword(event: FormEvent) {
    event.preventDefault();
    update({ keyword: keyword.trim() || undefined });
  }

  function sortBy(field: SortField) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
  }

  return (
    <Box>
      <Stack direction="row" sx={{ mb: 2, alignItems: "center" }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
          제품
        </Typography>
        <Can need="PRODUCT_MANAGE">
          <Button variant="contained" component={Link} to={PRODUCT_NEW_PATH}>
            제품 등록
          </Button>
        </Can>
      </Stack>

      <Stack
        direction="row"
        spacing={2}
        sx={{ mb: 2, flexWrap: "wrap" }}
        component="form"
        role="search"
        onSubmit={submitKeyword}
      >
        <TextField
          label="Item Code·제품명·모델명"
          size="small"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <FormControl size="small" sx={{ minWidth: 200, maxWidth: 360 }}>
          <InputLabel id="category-filter">품목군</InputLabel>
          <Select<string[]>
            multiple
            labelId="category-filter"
            label="품목군"
            value={selectedCategories}
            onChange={(e) => {
              const value = e.target.value;
              update({ categoryId: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(ids) =>
              ids.map((id) => categories.data?.find((c) => c.id === id)?.name ?? id).join(", ")
            }
          >
            {categories.data?.map((category) => (
              <MenuItem key={category.id} value={category.id}>
                <Checkbox size="small" checked={selectedCategories.includes(category.id ?? "")} />
                <ListItemText
                  primary={category.name}
                  secondary={category.isActive ? undefined : "사용 중지"}
                />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 140 }}>
          <InputLabel id="serial-filter">시리얼 관리</InputLabel>
          <Select
            labelId="serial-filter"
            label="시리얼 관리"
            value={query.serialManaged === undefined ? "" : String(query.serialManaged)}
            onChange={(e) => update({ serialManaged: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            <MenuItem value="true">시리얼 관리</MenuItem>
            <MenuItem value="false">수량 관리</MenuItem>
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 140 }}>
          <InputLabel id="active-filter">상태</InputLabel>
          <Select
            labelId="active-filter"
            label="상태"
            value={query.isActive === undefined ? "" : String(query.isActive)}
            onChange={(e) => update({ isActive: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            <MenuItem value="true">사용</MenuItem>
            <MenuItem value="false">사용 중지</MenuItem>
          </Select>
        </FormControl>
        <Button type="submit" variant="outlined">
          검색
        </Button>
      </Stack>

      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}

      <TableContainer>
        <Table size="small" aria-label="제품 목록" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              {COLUMNS.map((col) => (
                <TableCell key={col.label}>
                  {col.sort ? (
                    <TableSortLabel
                      active={sortField === col.sort}
                      direction={sortField === col.sort && sortDir === "desc" ? "desc" : "asc"}
                      onClick={() => sortBy(col.sort!)}
                    >
                      {col.label}
                    </TableSortLabel>
                  ) : (
                    col.label
                  )}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {list.data?.items?.map((product) => (
              <TableRow key={product.id} hover>
                <TableCell>
                  <Link to={`${PRODUCTS_PATH}/${product.id}`}>{product.itemCode}</Link>
                </TableCell>
                <TableCell>{product.productName}</TableCell>
                <TableCell>{product.modelName ?? ""}</TableCell>
                <TableCell>{product.manufacturer ?? ""}</TableCell>
                <TableCell>{product.category?.name}</TableCell>
                <TableCell>{product.unit}</TableCell>
                <TableCell>{product.serialManaged ? "시리얼" : "수량"}</TableCell>
                <TableCell>
                  <Chip
                    size="small"
                    label={product.isActive ? "사용" : "사용 중지"}
                    color={product.isActive ? "success" : "default"}
                  />
                </TableCell>
                <TableCell>{formatDateTime(product.createdAt)}</TableCell>
              </TableRow>
            ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMNS.length}>조건에 맞는 제품이 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination
        component="div"
        count={list.data?.totalCount ?? 0}
        page={(query.page ?? 1) - 1}
        rowsPerPage={query.size ?? DEFAULT_PAGE_SIZE}
        rowsPerPageOptions={PAGE_SIZES}
        labelRowsPerPage="한 페이지"
        onPageChange={(_, page) => update({ page: String(page + 1) }, true)}
        onRowsPerPageChange={(e) => update({ size: e.target.value })}
      />
    </Box>
  );
}
