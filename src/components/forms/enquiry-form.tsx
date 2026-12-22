"use client";

import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";

import { leadSchema } from "@/schemas/leads";

interface Service {
  id: string;
  name: string;
}

export default function EnquiryForm() {
  const [services, setServices] = useState<Service[]>([]);
  const [serviceId, setServiceId] = useState("");
  const [loading, setLoading] = useState(false);
  const [fetchingServices, setFetchingServices] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Fetch services from database

  useEffect(() => {
    async function fetchServices() {
      try {
        const response = await fetch("/api/services");

        if (!response.ok) {
          throw new Error("Failed to fetch services");
        }

        const data = await response.json();
        setServices(data);
      } catch {
        setError("Failed to load services");
      } finally {
        setFetchingServices(false);
      }
    }

    fetchServices();
  }, []);

  // Handle form submission

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const form = e.currentTarget;

    setError("");
    setSuccess("");

    const formData = new FormData(form);

    const data = {
      customerName: formData.get("customerName"),
      mobileNumber: formData.get("mobileNumber"),
      city: formData.get("city"),
      description: formData.get("description"),
      serviceId,
    };

    // Zod validation

    const result = leadSchema.safeParse(data);

    if (!result.success) {
      setError(result.error.issues[0].message);
      return;
    }

    setLoading(true);

    try {
      const response = await fetch("/api/leads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(result.data),
      });

      const responseData = await response.json();

      if (!response.ok) {
        setError(responseData.error);
        return;
      }

      setSuccess("Enquiry submitted successfully!");

      form.reset();
      setServiceId("");
    } catch {
      setError("Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Customer Name */}

      <div className="space-y-2">
        <Label htmlFor="customerName">Customer Name</Label>
        <Input
          id="customerName"
          name="customerName"
          placeholder="Enter your name"
          required
        />
      </div>

      {/* Mobile Number */}

      <div className="space-y-2">
        <Label htmlFor="mobileNumber">Mobile Number</Label>
        <Input
          id="mobileNumber"
          name="mobileNumber"
          type="tel"
          placeholder="Enter mobile number"
          required
        />
      </div>

      {/* City */}

      <div className="space-y-2">
        <Label htmlFor="city">City</Label>
        <Input id="city" name="city" placeholder="Enter your city" required />
      </div>

      {/* Service Type */}

      <div className="space-y-2">
        <Label htmlFor="serviceId">Service Type</Label>

        <Select
          value={serviceId}
          onValueChange={(value) => setServiceId(value ?? "")}
          disabled={fetchingServices}
        >
          <SelectTrigger id="serviceId" className="w-full">
            <SelectValue placeholder="Select a service">
              {services.find((s) => s.id === serviceId)?.name}
            </SelectValue>
          </SelectTrigger>

          <SelectContent>
            {services.map((service) => (
              <SelectItem key={service.id} value={service.id}>
                {service.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Description */}

      <div className="space-y-2">
        <Label htmlFor="description">Description</Label>
        <Textarea
          id="description"
          name="description"
          placeholder="Describe your requirements"
          rows={4}
          required
        />
      </div>

      {/* Error Message */}

      {error && (
        <p role="alert" className="text-sm text-red-500">
          {error}
        </p>
      )}

      {/* Success Message */}

      {success && (
        <p role="status" className="text-sm text-green-500">
          {success}
        </p>
      )}

      {/* Submit Button */}

      <Button
        type="submit"
        className="w-full"
        disabled={loading || fetchingServices || !services.length}
      >
        {loading ? "Submitting..." : "Submit Enquiry"}
      </Button>
    </form>
  );
}
