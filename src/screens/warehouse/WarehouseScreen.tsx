import { Box, Tab, Tabs, Typography } from "@mui/material";
import { useSearchParams } from "react-router";
import { LocationTab } from "./LocationTab";
import { WarehouseTab } from "./WarehouseTab";

/**
 * S-25 창고·위치 관리. 조회는 누구나, 추가·고치기·사용 중지·삭제는 MASTER_MANAGE. 탭과 검색
 * 조건은 주소에 담고, 탭을 바꾸면 검색 조건은 지운다 (컨벤션 2절).
 */
export function WarehouseScreen() {
  const [search, setSearch] = useSearchParams();
  const tab = search.get("tab") === "location" ? "location" : "warehouse";

  return (
    <Box>
      <Typography variant="h5" component="h1" sx={{ mb: 1 }}>
        창고·위치
      </Typography>
      <Tabs
        value={tab}
        onChange={(_, next: string) => setSearch(next === "location" ? { tab: "location" } : {})}
        sx={{ mb: 2 }}
      >
        <Tab value="warehouse" label="창고" />
        <Tab value="location" label="위치" />
      </Tabs>
      {tab === "location" ? <LocationTab /> : <WarehouseTab />}
    </Box>
  );
}
