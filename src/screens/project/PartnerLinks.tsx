import {
  Button,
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
import { Link } from "react-router";
import { LongCell } from "../common/ListTable";
import { formatQuantity } from "../common/lists";
import { QueryNotice } from "../common/QueryState";
import {
  documentStatusLabel,
  projectLabel,
  projectStatusLabel,
  PROJECTS_PATH,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useProjectList,
  useTradeDocumentList,
} from "./projects";

const PREVIEW_SIZE = 10;

/**
 * S-27 거래처 상세 안의 "거래처로 프로젝트 찾기"(B7). 이 거래처가 고객사이거나 거래 문서의 거래처인
 * 프로젝트(공급사도 찾힘)와 이 거래처의 거래 문서를 최근 것부터 10개씩 보여 주고 전체는 목록 화면으로 넘긴다.
 */
export function PartnerLinks({ partnerId }: { partnerId: string }) {
  const projects = useProjectList({ partnerId, size: PREVIEW_SIZE });
  const documents = useTradeDocumentList({ partnerId, size: PREVIEW_SIZE });
  const projectCount = projects.data?.totalCount ?? 0;
  const documentCount = documents.data?.totalCount ?? 0;

  return (
    <Stack spacing={3}>
      <Stack spacing={1}>
        <Stack direction="row" sx={{ alignItems: "center" }}>
          <Typography variant="h6" component="h2" sx={{ flexGrow: 1 }}>
            연결된 프로젝트
          </Typography>
          {projectCount > PREVIEW_SIZE && (
            <Button component={Link} to={`${PROJECTS_PATH}?partnerId=${partnerId}`}>
              모두 보기 ({formatQuantity(projectCount)})
            </Button>
          )}
        </Stack>
        <QueryNotice query={projects} />
        {projects.isPending && <LinearProgress aria-label="연결된 프로젝트 불러오는 중" />}
        {projects.data && (
          <TableContainer>
            <Table size="small" aria-label="연결된 프로젝트" sx={{ whiteSpace: "nowrap" }}>
              <TableHead>
                <TableRow>
                  <TableCell>프로젝트</TableCell>
                  <TableCell>상태</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {projects.data.items?.map((project) => (
                  <TableRow key={project.id}>
                    <TableCell>
                      <Link to={`${PROJECTS_PATH}/${project.id}`}>{projectLabel(project)}</Link>
                    </TableCell>
                    <TableCell>{projectStatusLabel(project.status)}</TableCell>
                  </TableRow>
                ))}
                {projects.data.items?.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={2}>이 거래처와 연결된 프로젝트가 없습니다.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Stack>

      <Stack spacing={1}>
        <Stack direction="row" sx={{ alignItems: "center" }}>
          <Typography variant="h6" component="h2" sx={{ flexGrow: 1 }}>
            거래 문서
          </Typography>
          {documentCount > PREVIEW_SIZE && (
            <Button component={Link} to={`${TRADE_DOCUMENTS_PATH}?partnerId=${partnerId}`}>
              모두 보기 ({formatQuantity(documentCount)})
            </Button>
          )}
        </Stack>
        <QueryNotice query={documents} />
        {documents.isPending && <LinearProgress aria-label="거래 문서 불러오는 중" />}
        {documents.data && (
          <TableContainer>
            <Table size="small" aria-label="이 거래처의 거래 문서" sx={{ whiteSpace: "nowrap" }}>
              <TableHead>
                <TableRow>
                  <TableCell>문서번호</TableCell>
                  <TableCell>상태</TableCell>
                  <TableCell>구분</TableCell>
                  <TableCell>프로젝트</TableCell>
                  <TableCell>문서일</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {documents.data.items?.map((doc) => (
                  <TableRow key={doc.id}>
                    <TableCell>
                      <Link to={`${TRADE_DOCUMENTS_PATH}/${doc.id}`}>
                        {doc.documentNo || "(번호 없음)"}
                      </Link>
                    </TableCell>
                    <TableCell>{documentStatusLabel(doc.status)}</TableCell>
                    <TableCell>{tradeTypeLabel(doc.tradeType)}</TableCell>
                    <LongCell text={projectLabel(doc.project)} maxWidth={200} />
                    <TableCell>{doc.documentDate}</TableCell>
                  </TableRow>
                ))}
                {documents.data.items?.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5}>이 거래처의 거래 문서가 없습니다.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Stack>
    </Stack>
  );
}
