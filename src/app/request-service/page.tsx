import EnquiryForm from "@/components/forms/enquiry-form";

export default function RequestServicePage() {
  return (
    <main className="mx-auto max-w-lg px-6 py-12">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Request a Service</h1>

        <p className="text-sm text-muted-foreground">
          Fill in your details to submit a service enquiry.
        </p>
      </div>

      <EnquiryForm />
    </main>
  );
}
