import { RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { ApiClientError, getErrorMessage } from "../../api/client.js";
import { Button } from "../../components/ui/button.js";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "../../components/ui/card.js";

export function CourseErrorCard({
  error,
  isFetching,
  onRetry,
}: {
  readonly error: unknown;
  readonly isFetching: boolean;
  readonly onRetry: () => void;
}) {
  const notFound =
    error instanceof ApiClientError && error.code === "course_not_found";

  return (
    <Card>
      <CardHeader>
        <h1 className="font-display text-2xl font-semibold leading-tight tracking-tight">
          {notFound ? "课程不存在" : "无法读取课程"}
        </h1>
        <CardDescription>{getErrorMessage(error)}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-3">
        {!notFound ? (
          <Button
            type="button"
            variant="outline"
            loading={isFetching}
            onClick={onRetry}
          >
            {isFetching ? (
              "正在重试…"
            ) : (
              <>
                <RefreshCw aria-hidden="true" />
                重试
              </>
            )}
          </Button>
        ) : null}
        <Button asChild variant="outline">
          <Link to="/">返回课程列表</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
