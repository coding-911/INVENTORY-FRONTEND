import { Autocomplete, Box, Stack, TextField, Typography } from "@mui/material";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { pickerList } from "../common/picker";
import { RULED, RULED_ITEM } from "../common/SubjectBar";
import { PartnerPicker, type PartnerChoice } from "../partner/PartnerPicker";
import { projectLabel } from "../project/projects";
import { ProjectPicker, type ProjectChoice } from "../project/ProjectPicker";
import { useDeliveryList } from "./deliveries";
import type { components } from "../../api/schema";

type Delivery = components["schemas"]["DeliveryResponse"];

const deliveryText = (d: Delivery) =>
  [d.deliveryNo, d.deliveryDate, projectLabel(d.project), d.customer?.partnerName]
    .filter(Boolean)
    .join(" · ");

/**
 * S-64 고객 반품에서 납품 회차를 고른다(OP6). 수량 제품은 납품 회차에서만 반품 받으므로, 화면을 나가 납품 현황을 찾지
 * 않고 여기서 납품처·프로젝트로 좁혀 최근 처리된 납품 회차(최근 50건)를 고른다. 고르면 ?delivery=로 바꿔 그 회차의
 * 품목 표를 연다(뒤로 가기는 이 화면).
 */
export function DeliveryChooser() {
  const [, setSearch] = useSearchParams();
  const [customer, setCustomer] = useState<PartnerChoice | null>(null);
  const [project, setProject] = useState<ProjectChoice | null>(null);
  const list = useDeliveryList({
    customerId: customer?.id,
    projectId: project?.id,
    status: ["POSTED"],
    size: 50,
    sort: ["deliveryDate,desc"],
  });
  return (
    <Box sx={{ ...RULED, ...RULED_ITEM }}>
      <Stack spacing={1.5}>
        <Typography variant="subtitle2" component="p">
          수량 제품은 납품 회차에서 반품 받습니다. 납품 회차를 고르면 그 회차의 품목이 열립니다.
        </Typography>
        <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
          <PartnerPicker
            label="납품처"
            preferRole="CUSTOMER"
            value={customer}
            onChange={setCustomer}
          />
          <ProjectPicker label="프로젝트" anyStatus value={project} onChange={setProject} />
          <Autocomplete<Delivery>
            value={null}
            onChange={(_, next) => {
              if (next?.id) setSearch({ delivery: next.id });
            }}
            options={list.data?.items ?? []}
            getOptionLabel={deliveryText}
            isOptionEqualToValue={(option, selected) => option.id === selected.id}
            {...pickerList(list, "조건에 맞는 납품 회차가 없습니다")}
            sx={{ minWidth: 360, flex: 1 }}
            renderInput={(params) => (
              <TextField {...params} label="납품 회차" helperText="최근 납품부터 50건" />
            )}
          />
        </Stack>
      </Stack>
    </Box>
  );
}
