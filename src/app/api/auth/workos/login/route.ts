import { startWorkOSLogin } from "@/lib/partners/workos";
export const dynamic = "force-dynamic";
export function GET(request: Request) { return startWorkOSLogin(request); }
