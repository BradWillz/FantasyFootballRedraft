import HomeButton from "@/components/HomeButton";
import LadbrokesClient from "./LadbrokesClient";

export default function LadbrokesPage() {
  return (
    <main className="redraft-tool min-h-screen p-4 sm:p-6 md:p-8">
      <div className="max-w-7xl mx-auto">
        <div className="mb-6 sm:mb-8 flex items-center gap-3">
          <HomeButton />
        </div>

        <div className="tool-feature">
          <LadbrokesClient />
        </div>
      </div>
    </main>
  );
}

