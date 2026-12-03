import {
  Alert,
  Box,
  Checkbox,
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
  Button,
} from "@mui/material";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { DEFAULT_PAGE_SIZE, nextSearch, PAGE_SIZES } from "../common/lists";
import { ownerLabel } from "../inventory/inventory";
import {
  EQUIPMENT_PATH,
  EQUIPMENT_STATUSES,
  equipmentStatusLabel,
  MIN_SERIAL_SEARCH,
  serialLabel,
  toEquipmentQuery,
  useEquipmentList,
} from "./equipment";

const COLUMNS = [
  { label: "시리얼", sort: "serialNo" },
  { label: "Item Code", sort: "itemCode" },
  { label: "제품명", sort: "productName" },
  { label: "상태", sort: "status" },
  { label: "현재 위치" },
  { label: "소유" },
  { label: "납품처" },
  { label: "마지막 처리일", sort: "lastEventDate" },
];

/**
 * S-45 장비 목록. 시리얼 일부(3자 이상, 대소문자 무시)와 상태로 장비를 찾는다. 조건은 주소에 담는다.
 */
export function EquipmentListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toEquipmentQuery(search);
  const list = useEquipmentList(query);
  const [serialNo, setSerialNo] = useState(search.get("serialNo") ?? "");
  const [tooShort, setTooShort] = useState(false);
  const statuses = query.status ?? [];
  const [sortField, sortDir] = (query.sort?.[0] ?? "itemCode,asc").split(",");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = serialNo.trim();
    // 서버도 1~2자는 받지 않는다(시리얼 인덱스가 3글자 조각으로 찾는다).
    if (value && value.length < MIN_SERIAL_SEARCH) {
      setTooShort(true);
      return;
    }
    setTooShort(false);
    update({ serialNo: value || undefined });
  }

  function sortBy(field: string) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
  }

  return (
    <Box>
      <Typography variant="h5" component="h1" sx={{ mb: 2 }}>
        장비
      </Typography>

      <Stack
        direction="row"
        spacing={2}
        sx={{ mb: 2, flexWrap: "wrap", alignItems: "flex-start" }}
        component="form"
        role="search"
        onSubmit={submit}
      >
        <TextField
          label="시리얼"
          size="small"
          value={serialNo}
          onChange={(e) => setSerialNo(e.target.value)}
          error={tooShort}
          helperText={tooShort ? `${MIN_SERIAL_SEARCH}자 이상 넣어 주세요` : undefined}
        />
        <FormControl size="small" sx={{ minWidth: 180, maxWidth: 360 }}>
          <InputLabel id="status-filter">상태</InputLabel>
          <Select<string[]>
            multiple
            labelId="status-filter"
            label="상태"
            value={statuses}
            onChange={(e) => {
              const value = e.target.value;
              update({ status: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(values) => values.map(equipmentStatusLabel).join(", ")}
          >
            {EQUIPMENT_STATUSES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                <Checkbox size="small" checked={statuses.includes(s.value)} />
                <ListItemText primary={s.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 150 }}>
          <InputLabel id="serial-status-filter">시리얼 확인</InputLabel>
          <Select
            labelId="serial-status-filter"
            label="시리얼 확인"
            value={query.serialStatus ?? ""}
            onChange={(e) => update({ serialStatus: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            <MenuItem value="CONFIRMED">확인됨</MenuItem>
            <MenuItem value="UNKNOWN">미확인</MenuItem>
          </Select>
        </FormControl>
        <Button type="submit" variant="outlined">
          검색
        </Button>
      </Stack>

      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}

      <TableContainer>
        <Table size="small" aria-label="장비 목록" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              {COLUMNS.map((col) => (
                <TableCell key={col.label}>
                  {col.sort ? (
                    <TableSortLabel
                      active={sortField === col.sort}
                      direction={sortField === col.sort && sortDir === "desc" ? "desc" : "asc"}
                      onClick={() => sortBy(col.sort)}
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
            {list.data?.items?.map((e) => (
              <TableRow key={e.id} hover>
                <TableCell>
                  <Link to={`${EQUIPMENT_PATH}/${e.id}`}>{serialLabel(e.serialNo)}</Link>
                </TableCell>
                <TableCell>{e.product?.itemCode}</TableCell>
                <TableCell>{e.product?.productName}</TableCell>
                <TableCell>{equipmentStatusLabel(e.status)}</TableCell>
                <TableCell>
                  {e.currentLocation
                    ? `${e.currentLocation.locationCode} ${e.currentLocation.locationName}`
                    : ""}
                </TableCell>
                <TableCell>{ownerLabel(e.ownerType, e.ownerPartner?.partnerName)}</TableCell>
                <TableCell>{e.deliveredPartner?.partnerName ?? ""}</TableCell>
                <TableCell>{e.lastEventDate}</TableCell>
              </TableRow>
            ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMNS.length}>조건에 맞는 장비가 없습니다.</TableCell>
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
