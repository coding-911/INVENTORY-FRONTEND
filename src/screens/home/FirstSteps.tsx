import { Box, List, ListItemText, Typography } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId } from "react";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { partnerKeys, periodClosingKeys, productKeys, warehouseKeys } from "../../api/invalidation";
import { useCan } from "../../auth/can";
import { useMe } from "../../auth/me";
import { PRE_CUTOVER_PATH } from "../equipment/equipment";
import { StatusChip } from "../common/DetailList";
import { OPENING_PATH, useCutover } from "../inventory/inventory";
import { PARTNERS_PATH } from "../partner/partners";
import { PRODUCTS_PATH } from "../product/products";
import { WAREHOUSES_PATH } from "../warehouse/warehouses";
import { readFirstStepsShown, saveFirstStepsShown } from "./home";
import { LinkRow, TOP_RULE } from "./parts";

// 수만 보는 조회.
const ONE = { page: 1, size: 1 };
const INTERNAL = { ...ONE, locationType: ["INTERNAL" as const] };
const EXTERNAL = { ...ONE, locationType: ["REPAIR" as const, "LOAN_OUT" as const] };
// 마감한 달이 하나라도 있는지 보려고 기준일부터 이번 달까지 받는다.
const MONTHS = { page: 1, size: 200 };

/** 이 칸의 높이(제목부터 마지막 줄까지). */
const PLACE = { height: 357, "@media (pointer: coarse)": { height: 393 } };

interface Step {
  label: string;
  /** 끝났는지. undefined면 아직 모른다(읽는 중이거나 못 읽음). */
  done: boolean | undefined;
  to: string;
}

/**
 * 홈의 "처음 시작"(MS2). 처음 쓰는 회사가 기준 정보 → 기준일 → 초기 재고 순서로 설정하게 한다. 기준 정보 관리(MASTER_MANAGE)나
 * 재고 조정(STOCK_ADJUST)이 있는 사람에게만 보이고, 마감한 달이 생기면(처음 설정이 끝난 회사) 숨는다. 끝났는지는 목록의 건수와
 * 기준일 조회로 본다. 기준일 전 납품 장비는 없는 회사도 있어 끝 표시 없이 링크만 둔다.
 */
export function FirstSteps() {
  const masters = useCan("MASTER_MANAGE");
  const adjusts = useCan("STOCK_ADJUST");
  const shown = masters || adjusts;
  const headingId = useId();
  const userId = useMe().data?.id ?? "";

  const count = <T,>(key: readonly unknown[], fetch: () => Promise<T>) => ({
    queryKey: key,
    queryFn: fetch,
    enabled: shown,
  });
  const months = useQuery(
    count(periodClosingKeys.list(MONTHS), async () =>
      unwrap(await api.GET("/api/v1/inventory/period-closing", { params: { query: MONTHS } })),
    ),
  );
  const warehouses = useQuery(
    count(warehouseKeys.list(ONE), async () =>
      unwrap(await api.GET("/api/v1/warehouse", { params: { query: ONE } })),
    ),
  );
  const internal = useQuery(
    count(warehouseKeys.locationList(INTERNAL), async () =>
      unwrap(await api.GET("/api/v1/warehouse/location", { params: { query: INTERNAL } })),
    ),
  );
  const external = useQuery(
    count(warehouseKeys.locationList(EXTERNAL), async () =>
      unwrap(await api.GET("/api/v1/warehouse/location", { params: { query: EXTERNAL } })),
    ),
  );
  const partners = useQuery(
    count(partnerKeys.list(ONE), async () =>
      unwrap(await api.GET("/api/v1/partner", { params: { query: ONE } })),
    ),
  );
  const products = useQuery(
    count(productKeys.list(ONE), async () =>
      unwrap(await api.GET("/api/v1/product", { params: { query: ONE } })),
    ),
  );
  const cutover = useCutover();

  // 마감한 달이 있으면 처음 설정은 끝났다.
  const open = months.data && !months.data.items?.some((m) => m.status === "CLOSED");
  useEffect(() => {
    if (shown && open !== undefined) saveFirstStepsShown(userId, open);
  }, [shown, open, userId]);

  // 읽는 동안에는 그리지 않는다(나타났다 사라지지 않게). 지난번에 보였으면 자리만 비워 둬 아래가 밀리지 않게 한다.
  if (shown && months.isPending && readFirstStepsShown(userId)) {
    return <Box aria-hidden sx={{ ...PLACE, mb: 4 }} />;
  }
  if (!shown || !open) return null;

  const has = (data: { totalCount?: number } | undefined) =>
    data?.totalCount === undefined ? undefined : data.totalCount > 0;
  const both = (a: boolean | undefined, b: boolean | undefined) =>
    a === undefined || b === undefined ? undefined : a && b;
  const steps: Step[] = [
    {
      label: "창고와 자사 위치",
      done: both(has(warehouses.data), has(internal.data)),
      to: WAREHOUSES_PATH,
    },
    { label: "거래처", done: has(partners.data), to: PARTNERS_PATH },
    {
      label: "수리처·대여처 위치(거래처를 먼저 등록)",
      done: has(external.data),
      to: `${WAREHOUSES_PATH}?tab=location`,
    },
    { label: "제품", done: has(products.data), to: PRODUCTS_PATH },
    {
      label: "기준일 정하기",
      done: cutover.data ? !!cutover.data.cutoverDate : undefined,
      to: OPENING_PATH,
    },
    // 초기 재고를 넣으면(또는 기준일 전 납품 장비·마감이 생기면) 기준일이 잠긴다.
    { label: "초기 재고 넣기", done: cutover.data?.locked, to: OPENING_PATH },
  ];
  const left = steps.filter((s) => s.done === false).length;

  return (
    <Box component="section" aria-labelledby={headingId} sx={{ mb: 4 }}>
      <Typography id={headingId} component="h2" variant="h6" sx={{ mb: 1 }}>
        처음 시작
      </Typography>
      <Box sx={TOP_RULE}>
        <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
          {left > 0
            ? `위에서부터 차례로 설정합니다. 남은 일 ${left}개`
            : "처음 설정을 마쳤습니다. 첫 달을 마감하면 이 칸은 사라집니다."}
        </Typography>
        <List
          dense
          disablePadding
          aria-label="처음 시작 순서"
          sx={{ borderTop: 1, borderColor: "divider" }}
        >
          {steps.map((step, i) => (
            <LinkRow key={step.label} to={step.to} minHeight={38}>
              <ListItemText primary={`${i + 1}. ${step.label}`} sx={{ my: 0 }} />
              {step.done !== undefined && (
                <StatusChip
                  label={step.done ? "완료" : "남음"}
                  tone={step.done ? "positive" : "neutral"}
                />
              )}
            </LinkRow>
          ))}
          <LinkRow to={PRE_CUTOVER_PATH} minHeight={51}>
            <ListItemText
              primary="기준일 전에 납품한 장비 등록"
              secondary="보증을 관리할 납품 장비가 있을 때만"
              sx={{ my: 0 }}
            />
          </LinkRow>
        </List>
      </Box>
    </Box>
  );
}
