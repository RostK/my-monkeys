import { GreetingBanner } from "@/components/GreetingBanner/GreetingBanner";
import { Footer } from "@/components/Footer/Footer";

export default async function HomePage() {
  return (
    <main>
      <GreetingBanner />
      <Footer />
    </main>
  );
}
