import { MASTER_HUB } from "../common/menu";
import { Box, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { useSearchParams } from "react-router";
import { LocationTab } from "./LocationTab";
import { WarehouseTab } from "./WarehouseTab";
import { HubTabs, PageHeader } from "../common/PageHeader";

/**
 * S-25 창고·위치 관리. 조회는 누구나, 추가·고치기·사용 중지·삭제는 MASTER_MANAGE. 탭과 검색
 * 조건은 주소에 담고, 탭을 바꾸면 검색 조건은 지운다 (컨벤션 2절).
 */
export function WarehouseScreen() {
  const [search, setSearch] = useSearchParams();
  const tab = search.get("tab") === "location" ? "location" : "warehouse";

  return (
    <Box>
      <PageHeader title="창고·위치" />
      <HubTabs hub={MASTER_HUB} />
      <ToggleButtonGroup
        exclusive
        size="small"
        aria-label="보기"
        value={tab}
        onChange={(_, next: string | null) =>
          next && setSearch(next === "location" ? { tab: "location" } : {})
        }
        sx={{ mb: 2 }}
      >
        <ToggleButton value="warehouse">창고</ToggleButton>
        <ToggleButton value="location">위치</ToggleButton>
      </ToggleButtonGroup>
      {tab === "location" ? <LocationTab /> : <WarehouseTab />}
    </Box>
  );
}
