import { ADMIN_HUB } from "../common/menu";
import { Box, Button, Stack, TableCell, TableRow, Typography } from "@mui/material";
import { useState } from "react";
import { CurrencyActiveDialog, CurrencyAddDialog, CurrencyRenameDialog } from "./CurrencyDialogs";
import { KRW, useCurrencies, type Currency } from "./currencies";
import { HubTabs, PageHeader } from "../common/PageHeader";
import { ListTable } from "../common/ListTable";
import { StatusChip } from "../common/DetailList";

/** S-93 통화 관리. 통화는 지우지 않고 끈다. 몇 개뿐인 코드 표라 페이지·필터 없이 모두 보여 준다. */
export function CurrencyScreen() {
  const list = useCurrencies();
  const [adding, setAdding] = useState(false);
  // 대상은 닫힌 뒤에도 남겨 둔다. 닫히는 동안 대화상자 내용이 비지 않게.
  const [target, setTarget] = useState<Currency>();
  const [action, setAction] = useState<"rename" | "toggle">();

  function start(currency: Currency, next: "rename" | "toggle") {
    setTarget(currency);
    setAction(next);
  }

  return (
    <Box>
      <PageHeader
        title="통화"
        actions={
          <Button variant="contained" onClick={() => setAdding(true)}>
            통화 추가
          </Button>
        }
      />
      <HubTabs hub={ADMIN_HUB} />
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        외화를 켜면 금액을 넣는 곳에 통화·환율 칸이 보입니다. 끈 통화는 새 금액에 고를 수 없고, 이미
        넣은 금액은 그대로입니다.
      </Typography>

      <ListTable
        label="통화 목록"
        columns={[
          { label: "코드" },
          { label: "이름" },
          { label: "소수 자리" },
          { label: "상태" },
          { label: "", key: "a4" },
        ]}
        query={list}
        rowCount={list.data?.length ?? 0}
        empty="통화가 없습니다."
      >
        {list.data?.map((currency) => (
          <TableRow key={currency.code} hover>
            <TableCell>{currency.code}</TableCell>
            <TableCell>{currency.name}</TableCell>
            <TableCell>{currency.minorUnit}</TableCell>
            <TableCell>
              <StatusChip
                label={currency.isActive ? "켜짐" : "꺼짐"}
                tone={currency.isActive ? "positive" : "neutral"}
              />
            </TableCell>
            <TableCell align="right">
              <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
                <Button
                  aria-label={`${currency.code} 이름 바꾸기`}
                  onClick={() => start(currency, "rename")}
                >
                  이름 바꾸기
                </Button>
                {currency.code === KRW ? (
                  <Typography variant="caption" color="text.secondary" sx={{ alignSelf: "center" }}>
                    원화는 끌 수 없습니다
                  </Typography>
                ) : (
                  <Button
                    aria-label={`${currency.code} ${currency.isActive ? "끄기" : "켜기"}`}
                    onClick={() => start(currency, "toggle")}
                  >
                    {currency.isActive ? "끄기" : "켜기"}
                  </Button>
                )}
              </Stack>
            </TableCell>
          </TableRow>
        ))}
      </ListTable>

      <CurrencyAddDialog open={adding} onClose={() => setAdding(false)} />
      <CurrencyRenameDialog
        open={action === "rename"}
        currency={target}
        onClose={() => setAction(undefined)}
      />
      <CurrencyActiveDialog
        open={action === "toggle"}
        currency={target}
        onClose={() => setAction(undefined)}
      />
    </Box>
  );
}
