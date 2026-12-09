-- Privacy requests (spec slide 82): marks an advertiser whose personal details were anonymised after an approved request.
ALTER TABLE "Advertiser" ADD COLUMN IF NOT EXISTS "anonymizedAt" TIMESTAMP(3);
