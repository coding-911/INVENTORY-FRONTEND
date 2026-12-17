import { MASTER_HUB } from "../common/menu";
import { Box, Button, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Can } from "../../auth/can";
import { LocationFormDialog } from "./LocationDialogs";
import { LocationTab } from "./LocationTab";
import { WarehouseFormDialog } from "./WarehouseDialogs";
import { WarehouseTab } from "./WarehouseTab";
import { HubTabs, PageHeader } from "../common/PageHeader";

/**
 * S-25 창고·위치 관리. 조회는 누구나, 등록·고치기·사용 중지·삭제는 MASTER_MANAGE. 탭과 검색
 * 조건은 주소에 담고, 탭을 바꾸면 검색 조건은 지운다 (컨벤션 2절). 등록 버튼은 화면 머리에 있어 등록 대화상자도
 * 여기서 열고, 고치기는 탭이 연다.
 */
export function WarehouseScreen() {
  const [search, setSearch] = useSearchParams();
  const tab = search.get("tab") === "location" ? "location" : "warehouse";
  const [adding, setAdding] = useState<"warehouse" | "location">();

  return (
    <Box>
      <PageHeader
        title="창고·위치"
        actions={
          <Can need="MASTER_MANAGE">
            <Button variant="contained" onClick={() => setAdding(tab)}>
              {tab === "location" ? "위치 등록" : "창고 등록"}
            </Button>
          </Can>
        }
      />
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
      <WarehouseFormDialog
        open={adding === "warehouse"}
        warehouse={undefined}
        onClose={() => setAdding(undefined)}
      />
      <LocationFormDialog
        open={adding === "location"}
        location={undefined}
        onClose={() => setAdding(undefined)}
      />
    </Box>
  );
}
