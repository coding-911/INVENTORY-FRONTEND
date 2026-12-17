import {
  Box,
  Button,
  CardActionArea,
  Paper,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { useId, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { permits } from "../../auth/can";
import { useMe } from "../../auth/me";
import { formatQuantity } from "../common/lists";
import { ListRow } from "../common/ListTable";
import { QueryNotice } from "../common/QueryState";
import { STOCK_PATH } from "../inventory/inventory";
import { PROJECTS_PATH, tradeTypeLabel, type TradeType } from "../project/projects";
import { readOverviewOpen, saveOverviewOpen, useHome, type Home } from "./home";

/**
 * 현황: 진행 중 프로젝트 수와 품목군별 창고 재고(홈 화면 집계 API, #76·#96). 할 일이 아니라 볼 것이라 처음에는 접어 두고,
 * 접은 동안에는 읽지 않는다. 홈에 할 일이 없는 사람에게는 펼쳐 보인다. 접고 편 것은 사람마다 이 브라우저에 저장한다.
 */
export function Overview() {
  const me = useMe().data;
  const userId = me?.id ?? "";
  const works = permits(me?.permissions ?? [], {
    anyOf: ["STOCK_OPERATE", "DOCUMENT_MANAGE", "APPROVE"],
  });
  const [open, setOpen] = useState(() => readOverviewOpen(userId) ?? !works);
  const headingId = useId();
  const bodyId = useId();
  return (
    <Box component="section" aria-labelledby={headingId} sx={{ mt: 4 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
        <Typography id={headingId} component="h2" variant="h6">
          현황
        </Typography>
        <Button
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          aria-label={open ? "현황 접기" : "현황 펼치기"}
          onClick={() => {
            setOpen(!open);
            saveOverviewOpen(userId, !open);
          }}
        >
          {open ? "접기" : "펼치기"}
        </Button>
      </Box>
      {open ? (
        <Box id={bodyId}>
          <StockSummary />
        </Box>
      ) : (
        <Typography variant="body2" color="text.secondary">
          진행 중 프로젝트 수와 품목군별 창고 재고
        </Typography>
      )}
    </Box>
  );
}

/** 누르면 S-30 프로젝트 목록을 같은 기준(진행 중, 스탁 제외, 그 구분의 취소되지 않은 문서가 있음)으로 연다. */
const PROJECT_TILES: {
  key: keyof NonNullable<Home["projectCounts"]>;
  tradeType: TradeType;
}[] = [
  { key: "purchase", tradeType: "PURCHASE" },
  { key: "sales", tradeType: "SALES" },
  { key: "preOrder", tradeType: "PRE_ORDER" },
];

/** 사용자마다 같고 홈을 열 때마다 다시 읽는다. */
function StockSummary() {
  const home = useHome();
  const projectsId = useId();
  const categoriesId = useId();
  const data = home.data;
  if (home.isError && !data) return <QueryNotice query={home} />;
  return (
    <>
      <QueryNotice query={home} />
      <Box component="section" aria-labelledby={projectsId}>
        <SummaryHeading id={projectsId}>진행 중 프로젝트</SummaryHeading>
        <Box
          sx={{
            display: "grid",
            gap: 2,
            maxWidth: 720,
            gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 160px), 1fr))",
          }}
        >
          {PROJECT_TILES.map(({ key, tradeType }) => {
            const label = tradeTypeLabel(tradeType);
            const count = data?.projectCounts?.[key];
            return (
              <Paper key={key} variant="outlined">
                <CardActionArea
                  component={Link}
                  to={`${PROJECTS_PATH}?tradeType=${tradeType}&status=ACTIVE&includeStock=false`}
                  aria-label={`${label} 프로젝트 보기`}
                  sx={{ px: 2, py: 1.5 }}
                >
                  <Typography variant="body2" color="text.secondary">
                    {label}
                  </Typography>
                  <Typography
                    variant="h5"
                    component="p"
                    aria-label={
                      count === undefined
                        ? undefined
                        : `${label} 프로젝트 ${formatQuantity(count)}개`
                    }
                    sx={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {formatQuantity(count)}
                  </Typography>
                </CardActionArea>
              </Paper>
            );
          })}
        </Box>
      </Box>
      <Box component="section" aria-labelledby={categoriesId} sx={{ mt: 3 }}>
        <SummaryHeading id={categoriesId}>품목군별 창고 재고</SummaryHeading>
        <CategoryTable categories={data && (data.categories ?? [])} />
      </Box>
    </>
  );
}

function SummaryHeading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Typography id={id} component="h3" variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>
      {children}
    </Typography>
  );
}

/**
 * 창고 재고는 자사 창고에 있는 재고 전부(상태·소유 전체), 배정 가능은 그중 배정할 수 있는 것. 누르면 S-40을 그 품목군·자사
 * 창고만으로(같은 범위) 연다.
 */
function CategoryTable({ categories }: { categories: Home["categories"] }) {
  if (!categories) return <Skeleton variant="rounded" height={120} sx={{ maxWidth: 720 }} />;
  if (categories.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary">
        품목군이 없습니다
      </Typography>
    );
  }
  return (
    <TableContainer component={Paper} variant="outlined" sx={{ maxWidth: 720 }}>
      <Table aria-label="품목군별 창고 재고">
        <TableHead>
          <TableRow>
            <TableCell>품목군</TableCell>
            <TableCell align="right">창고 재고</TableCell>
            <TableCell align="right">배정 가능</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {categories.map(({ category, warehouseQuantity, availableQuantity }) => {
            const to = `${STOCK_PATH}?categoryId=${category?.id}&internalOnly=true`;
            return (
              <ListRow key={category?.id} to={to}>
                <TableCell>
                  <Link to={to}>{category?.name}</Link>
                </TableCell>
                <TableCell align="right">{formatQuantity(warehouseQuantity ?? 0)}</TableCell>
                <TableCell align="right">{formatQuantity(availableQuantity ?? 0)}</TableCell>
              </ListRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
