import { z } from "zod";

// 운영 CSP는 new Function을 막는다(deploy/nginx.conf). Zod가 그것을 시험하다 CSP 위반을 남기지 않게 끈다
z.config({ jitless: true });
