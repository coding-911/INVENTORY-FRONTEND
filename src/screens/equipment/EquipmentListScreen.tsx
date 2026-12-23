import {
  Box,
  Checkbox,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  TableCell,
  TextField,
} from "@mui/material";
import { Link, useSearchParams } from "react-router";
import {
  DEFAULT_PAGE_SIZE,
  nextSearch,
  hasFilters,
  clearedSearch,
  useListSort,
} from "../common/lists";
import { MoreFilters } from "../common/MoreFilters";
import { ownerLabel } from "../inventory/inventory";
import { PartnerPicker } from "../partner/PartnerPicker";
import { usePartner } from "../partner/partners";
import { ProductPicker } from "../product/ProductPicker";
import { useProduct } from "../product/products";
import { ProjectPicker } from "../project/ProjectPicker";
import { useProject } from "../project/projects";
import { LocationPicker } from "../warehouse/LocationPicker";
import {
  EQUIPMENT_PATH,
  EQUIPMENT_STATUSES,
  equipmentStatusLabel,
  equipmentStatusHelp,
  equipmentStatusTone,
  MIN_SERIAL_SEARCH,
  toEquipmentQuery,
  useEquipmentList,
  useLocationOf,
  useSerialSearch,
} from "./equipment";
import { FilterBar, ListTable, ListRow, LongCell, type ListColumn } from "../common/ListTable";
import { StatusChip } from "../common/DetailList";
import { ExportButton } from "../common/ExportButton";
import { PageHeader } from "../common/PageHeader";

const COLUMNS: ListColumn[] = [
  { label: "시리얼", sort: "serialNo" },
  { label: "상태", sort: "status" },
  { label: "Item Code", sort: "itemCode" },
  { label: "제품명", sort: "productName" },
  { label: "현재 위치" },
  { label: "소유" },
  { label: "납품처" },
  { label: "마지막 처리일", sort: "lastEventDate" },
];

/**
 * S-45 장비 목록. 시리얼 일부(3자 이상, 대소문자 무시)·상태·제품·위치·납품처·프로젝트로 장비를 찾는다. 조건은 주소에 담고,
 * 다른 화면이 건 조건(제품 상세의 productId, 거래처 상세의 deliveredPartnerId 등)도 고르기 칸에 이름으로 보인다. 시리얼을 모르는
 * 장비는 "미확인" 칩과 "장비 보기" 링크로 보인다. 납품처·프로젝트는 "조건 더 보기" 안에 접어 둔다.
 */
export function EquipmentListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toEquipmentQuery(search);
  const list = useEquipmentList(query);
  const serialNo = useSerialSearch();
  const statuses = query.status ?? [];
  const sort = useListSort(COLUMNS, "itemCode,asc", serialNo.changes);
  // 주소의 id로 고르기 칸에 보일 이름을 가져온다.
  const product = useProduct(query.productId ?? "", !!query.productId);
  const location = useLocationOf(query.locationId);
  const partner = usePartner(query.deliveredPartnerId ?? "", !!query.deliveredPartnerId);
  const project = useProject(query.projectId ?? "");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...serialNo.changes, ...changes }, keepPage),
    );
  }

  return (
    <Box>
      <PageHeader title="장비" />

      <FilterBar
        onSubmit={() => serialNo.check() && update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField
          label="시리얼"
          value={serialNo.text}
          onChange={(e) => serialNo.setText(e.target.value)}
          error={serialNo.tooShort}
          helperText={serialNo.tooShort ? `${MIN_SERIAL_SEARCH}자 이상 넣어 주세요` : undefined}
        />
        <FormControl sx={{ minWidth: 180, maxWidth: 360 }}>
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
        <FormControl sx={{ minWidth: 150 }}>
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
        <ProductPicker
          includeInactive
          value={query.productId ? (product.data ?? { id: query.productId }) : null}
          onChange={(p) => update({ productId: p?.id })}
        />
        <LocationPicker
          label="위치"
          value={query.locationId ? (location.data ?? { id: query.locationId }) : null}
          onChange={(l) => update({ locationId: l?.id })}
        />
        <MoreFilters count={[query.deliveredPartnerId, query.projectId].filter(Boolean).length}>
          <PartnerPicker
            label="납품처"
            preferRole="CUSTOMER"
            value={
              query.deliveredPartnerId ? (partner.data ?? { id: query.deliveredPartnerId }) : null
            }
            onChange={(p) => update({ deliveredPartnerId: p?.id })}
          />
          <ProjectPicker
            anyStatus
            value={query.projectId ? (project.data ?? { id: query.projectId }) : null}
            onChange={(p) => update({ projectId: p?.id })}
          />
        </MoreFilters>
      </FilterBar>

      <ListTable
        label="장비 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 장비가 없습니다."
        actions={
          <ExportButton
            path="/api/v1/equipment/export"
            query={query}
            fileName="장비.csv"
            disabled={list.isPending}
          />
        }
        sort={sort}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((e) => (
          <ListRow key={e.id} to={`${EQUIPMENT_PATH}/${e.id}`}>
            <TableCell>
              {e.serialNo ? (
                <Link to={`${EQUIPMENT_PATH}/${e.id}`}>{e.serialNo}</Link>
              ) : (
                <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                  <StatusChip label="미확인" tone="warning" />
                  <Link to={`${EQUIPMENT_PATH}/${e.id}`}>장비 보기</Link>
                </Stack>
              )}
            </TableCell>
            <TableCell>
              <StatusChip
                label={equipmentStatusLabel(e.status)}
                tone={equipmentStatusTone(e.status)}
                description={equipmentStatusHelp(e.status)}
              />
            </TableCell>
            <TableCell>{e.product?.itemCode}</TableCell>
            <LongCell text={e.product?.productName} />
            <TableCell>
              {e.currentLocation
                ? `${e.currentLocation.locationCode} ${e.currentLocation.locationName}`
                : ""}
            </TableCell>
            <TableCell>{ownerLabel(e.ownerType, e.ownerPartner?.partnerName)}</TableCell>
            <TableCell>{e.deliveredPartner?.partnerName ?? ""}</TableCell>
            <TableCell>{e.lastEventDate}</TableCell>
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}
