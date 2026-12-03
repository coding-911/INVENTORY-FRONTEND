import {
  Alert,
  Box,
  Button,
  Chip,
  LinearProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { errorMessage } from "../../api/errors";
import { CurrencyActiveDialog, CurrencyAddDialog, CurrencyRenameDialog } from "./CurrencyDialogs";
import { KRW, useCurrencies, type Currency } from "./currencies";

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
      <Stack direction="row" sx={{ mb: 1, alignItems: "center" }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
          통화 관리
        </Typography>
        <Button variant="contained" onClick={() => setAdding(true)}>
          통화 추가
        </Button>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        외화를 켜면 금액을 넣는 곳에 통화·환율 칸이 보입니다. 끈 통화는 새 금액에 고를 수 없고, 이미
        넣은 금액은 그대로입니다.
      </Typography>

      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}

      <TableContainer>
        <Table size="small" aria-label="통화 목록" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>코드</TableCell>
              <TableCell>이름</TableCell>
              <TableCell>소수 자리</TableCell>
              <TableCell>상태</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {list.data?.map((currency) => (
              <TableRow key={currency.code} hover>
                <TableCell>{currency.code}</TableCell>
                <TableCell>{currency.name}</TableCell>
                <TableCell>{currency.minorUnit}</TableCell>
                <TableCell>
                  <Chip
                    size="small"
                    label={currency.isActive ? "켜짐" : "꺼짐"}
                    color={currency.isActive ? "success" : "default"}
                  />
                </TableCell>
                <TableCell align="right">
                  <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
                    <Button
                      size="small"
                      aria-label={`${currency.code} 이름 바꾸기`}
                      onClick={() => start(currency, "rename")}
                    >
                      이름 바꾸기
                    </Button>
                    {currency.code === KRW ? (
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{ alignSelf: "center" }}
                      >
                        원화는 끌 수 없습니다
                      </Typography>
                    ) : (
                      <Button
                        size="small"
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
          </TableBody>
        </Table>
      </TableContainer>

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
