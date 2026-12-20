import { ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "../components/ui/button.js";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "../components/ui/card.js";

export function NotFoundPage() {
  return (
    <Card className="mx-auto max-w-xl">
      <CardHeader className="gap-2">
        <p className="eyebrow">404</p>
        <h1 className="font-display text-2xl font-semibold leading-tight tracking-tight">
          页面不存在
        </h1>
        <CardDescription>这个地址没有对应的页面，可能是链接已经变化。</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline">
          <Link to="/">
            <ArrowLeft aria-hidden="true" />
            返回课程列表
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
