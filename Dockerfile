# 운영 화면 이미지(Nginx + 빌드 결과). GitHub Actions(release.yml)만 만든다. 빌드 전에 npm run build로 dist/를 만든다
FROM nginx:stable-alpine
ENV TZ=Asia/Seoul
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY dist/ /usr/share/nginx/html/
