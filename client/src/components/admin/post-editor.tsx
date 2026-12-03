import * as React from "react";
import { useState, useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { X, Save, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { Post } from "../../pages/admin/content";
import { apiRequest } from "@/lib/queryClient";

// Define the theme categories
const themeCategories = [
  { id: "gothic", name: "Gothic", description: "Dark, mysterious, and atmospheric" },
  { id: "haunted", name: "Haunted", description: "Ghosts, spirits, and supernatural phenomena" },
  { id: "psychological", name: "Psychological", description: "Mind games, unreliable narrators, and mental horror" },
  { id: "cosmic", name: "Cosmic Horror", description: "Lovecraftian unknown and existential dread" },
  { id: "folk", name: "Folk Horror", description: "Rural settings, ancient rituals, and isolated communities" },
  { id: "body", name: "Body Horror", description: "Graphic physical transformations and mutations" },
  { id: "paranormal", name: "Paranormal", description: "Supernatural entities and phenomena" },
  { id: "occult", name: "Occult", description: "Rituals, cults, and dark magic" },
  { id: "monster", name: "Monster", description: "Creatures, beasts, and inhuman threats" },
  { id: "apocalyptic", name: "Apocalyptic", description: "End of the world scenarios and aftermath" },
  { id: "science", name: "Science Fiction Horror", description: "Technology gone wrong and alien threats" },
  { id: "slasher", name: "Slasher", description: "Stalkers, killers, and physical violence" },
  { id: "survival", name: "Survival Horror", description: "Isolation, limited resources, and desperate circumstances" },
  { id: "dark-fantasy", name: "Dark Fantasy", description: "Fantastical worlds with horror elements" },
  { id: "historical", name: "Historical Horror", description: "Horror set in specific historical periods" }
];

// Define status options
const statusOptions = [
  { value: "published", label: "Published" },
  { value: "draft", label: "Draft" },
  { value: "pending", label: "Pending Review" },
  { value: "hidden", label: "Hidden" }
];

// Define the form schema
const postSchema = z.object({
  title: z.string().min(3, "Title must be at least 3 characters long"),
  slug: z.string().min(3, "Slug must be at least 3 characters long").regex(/^[a-z0-9-]+$/, "Slug can only contain lowercase letters, numbers, and hyphens"),
  excerpt: z.string().optional(),
  content: z.string().min(10, "Content must be at least 10 characters long"),
  status: z.enum(["published", "draft", "pending", "hidden"]),
  categories: z.array(z.string()).default([]),
  featuredImage: z.string().optional(),
  allowComments: z.boolean().default(true),
  isFeatured: z.boolean().default(false)
});

export type PostFormValues = z.infer<typeof postSchema>;

export interface PostEditorProps {
  post?: Post;
  onClose: () => void;
  onSaveSuccess?: () => void;
}

export default function PostEditor({ post, onClose, onSaveSuccess }: PostEditorProps) {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("content");
  const [isSaving, setIsSaving] = useState(false);
  const [previewContent, setPreviewContent] = useState("");

  // Set up form with default values
  const form = useForm<z.input<typeof postSchema>, unknown, PostFormValues>({
    resolver: zodResolver(postSchema),
    defaultValues: {
      title: post?.title || "",
      slug: post?.slug || "",
      excerpt: post?.excerpt || "",
      content: post?.content || "",
      status: post?.status || "draft",
      categories: post?.categories || [],
      featuredImage: post?.featuredImage || "",
      allowComments: true,
      isFeatured: post?.featured ?? false
    }
  });

  // Watch content for preview
  const contentValue = useWatch({
    control: form.control,
    name: "content",
  });

  // Update preview when content changes
  useEffect(() => {
    setPreviewContent(contentValue || "");
  }, [contentValue]);

  // Auto-generate slug from title
  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const title = e.target.value;
    form.setValue("title", title);
    
    // Only auto-generate slug if it hasn't been manually edited or is empty
    if (!post?.slug) {
      const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/\s+/g, "-");
      
      form.setValue("slug", slug);
    }
  };

  // Handle form submission
  const onSubmit = async (data: PostFormValues) => {
    setIsSaving(true);
    
    try {
      // Admin endpoints: create as the site author, or update any story (WordPress ones too).
      const statusMap = { published: 'publish', draft: 'draft', pending: 'pending', hidden: 'hidden' } as const;
      const body = {
        title: data.title,
        slug: data.slug,
        content: data.content,
        excerpt: data.excerpt || null,
        themeCategory: data.categories[0] ?? null,
        metadata: {
          status: statusMap[data.status],
          featured: data.isFeatured,
          categories: data.categories,
          featuredImage: data.featuredImage || null,
          allowComments: data.allowComments,
        },
      };
      await apiRequest(post ? `/api/admin/posts/${post.id}` : '/api/admin/posts', {
        method: post ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      });

      toast({
        title: post ? "Post Updated" : "Post Created",
        description: post ? "Your post has been updated successfully." : "Your post has been created successfully.",
      });
      
      if (onSaveSuccess) {
        onSaveSuccess();
      } else {
        onClose();
      }
    } catch (error) {
      toast({
        title: "Error",
        description: error instanceof Error && error.message ? error.message : "Failed to save your post. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit, (errors) => {
            // Show the tab that has the problem; otherwise Save looks like it did nothing.
            const fields = Object.keys(errors);
            const settingsFields = ["status", "categories", "featuredImage", "allowComments", "isFeatured"];
            setActiveTab(fields.every((f) => settingsFields.includes(f)) ? "settings" : "content");
            const first = Object.values(errors)[0] as { message?: string } | undefined;
            toast({ title: "Check the form", description: first?.message || "Some fields need attention.", variant: "destructive" });
          })}
        >
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="grid grid-cols-3 mb-4 w-full">
              <TabsTrigger value="content" className="px-2 py-1.5 md:px-4 md:py-2">Content</TabsTrigger>
              <TabsTrigger value="settings" className="px-2 py-1.5 md:px-4 md:py-2">Settings</TabsTrigger>
              <TabsTrigger value="preview" className="px-2 py-1.5 md:px-4 md:py-2">Preview</TabsTrigger>
            </TabsList>
            
            <TabsContent value="content" className="space-y-4">
              <FormField
                control={form.control}
                name="title"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Title</FormLabel>
                    <FormControl>
                      <Input 
                        placeholder="Enter post title" 
                        {...field} 
                        onChange={handleTitleChange}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              <FormField
                control={form.control}
                name="slug"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Slug</FormLabel>
                    <FormControl>
                      <Input 
                        placeholder="enter-post-slug" 
                        {...field} 
                      />
                    </FormControl>
                    <FormDescription>
                      The URL-friendly version of the title.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              <FormField
                control={form.control}
                name="excerpt"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Excerpt</FormLabel>
                    <FormControl>
                      <Textarea 
                        placeholder="Brief summary of the post" 
                        className="min-h-[100px] text-base"
                        {...field} 
                      />
                    </FormControl>
                    <FormDescription>
                      A short summary displayed in listings and search results.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              <FormField
                control={form.control}
                name="content"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Content</FormLabel>
                    <FormControl>
                      <Textarea 
                        placeholder="Write your story content here..." 
                        className="min-h-[250px] md:min-h-[300px] font-mono text-sm md:text-base"
                        {...field} 
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </TabsContent>
            
            <TabsContent value="settings" className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card>
                  <CardHeader>
                    <CardTitle>Publication Settings</CardTitle>
                    <CardDescription>Configure how and when this post appears</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <FormField
                      control={form.control}
                      name="status"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Status</FormLabel>
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                          >
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Select status" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {statusOptions.map((status) => (
                                <SelectItem key={status.value} value={status.value}>
                                  {status.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormDescription>
                            Control whether the post is publicly visible.
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    
                    <FormField
                      control={form.control}
                      name="featuredImage"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Featured Image URL</FormLabel>
                          <FormControl>
                            <Input 
                              placeholder="https://example.com/image.jpg" 
                              {...field} 
                            />
                          </FormControl>
                          <FormDescription>
                            Image displayed in listings and at the top of the post.
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    
                    <div className="flex space-x-2 md:space-x-4">
                      <FormField
                        control={form.control}
                        name="allowComments"
                        render={({ field }) => (
                          <FormItem className="flex items-center space-x-2">
                            <FormControl>
                              <Switch
                                checked={field.value}
                                onCheckedChange={field.onChange}
                              />
                            </FormControl>
                            <div>
                              <FormLabel className="text-sm md:text-base">Allow Comments</FormLabel>
                              <FormDescription className="text-xs md:text-sm">
                                Let readers leave comments on this post.
                              </FormDescription>
                            </div>
                          </FormItem>
                        )}
                      />
                    </div>
                    
                    <div className="flex space-x-2 md:space-x-4">
                      <FormField
                        control={form.control}
                        name="isFeatured"
                        render={({ field }) => (
                          <FormItem className="flex items-center space-x-2">
                            <FormControl>
                              <Switch
                                checked={field.value}
                                onCheckedChange={field.onChange}
                              />
                            </FormControl>
                            <div>
                              <FormLabel className="text-sm md:text-base">Featured Story</FormLabel>
                              <FormDescription className="text-xs md:text-sm">
                                Highlight this story on the homepage and listings.
                              </FormDescription>
                            </div>
                          </FormItem>
                        )}
                      />
                    </div>
                  </CardContent>
                </Card>
                
                <Card>
                  <CardHeader>
                    <CardTitle>Theme Categories</CardTitle>
                    <CardDescription>Select themes that best describe this story</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <ScrollArea className="h-[300px] md:h-[400px] pr-2 md:pr-4">
                      <FormField
                        control={form.control}
                        name="categories"
                        render={() => (
                          <FormItem>
                            <div className="space-y-2">
                              {themeCategories.map((category) => (
                                <FormField
                                  key={category.id}
                                  control={form.control}
                                  name="categories"
                                  render={({ field }) => {
                                    return (
                                      <FormItem
                                        key={category.id}
                                        className="flex items-start space-x-3 space-y-0 rounded-md border p-2 md:p-3 shadow-sm"
                                      >
                                        <FormControl>
                                          <Checkbox
                                            checked={field.value?.includes(category.id)}
                                            onCheckedChange={(checked) => {
                                              const updatedValue = checked
                                                ? [...field.value, category.id]
                                                : field.value?.filter(
                                                    (value) => value !== category.id
                                                  );
                                              field.onChange(updatedValue);
                                            }}
                                          />
                                        </FormControl>
                                        <div className="space-y-1">
                                          <FormLabel className="text-sm md:text-base font-medium">
                                            {category.name}
                                          </FormLabel>
                                          <FormDescription className="text-xs md:text-sm">
                                            {category.description}
                                          </FormDescription>
                                        </div>
                                      </FormItem>
                                    );
                                  }}
                                />
                              ))}
                            </div>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </ScrollArea>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
            
            <TabsContent value="preview" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>{form.getValues().title || "Post Title"}</CardTitle>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{form.getValues().status}</Badge>
                    {form.getValues().categories.map((category) => (
                      <Badge key={category} variant="secondary" className="text-xs md:text-sm">
                        {themeCategories.find(c => c.id === category)?.name || category}
                      </Badge>
                    ))}
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="prose dark:prose-invert max-w-none">
                    <div className="mb-4">
                      {form.getValues().excerpt || "No excerpt provided."}
                    </div>
                    <Separator className="my-4" />
                    <div className="whitespace-pre-wrap">
                      {previewContent || "No content to preview."}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
          
          <div className="flex justify-end space-x-3 mt-6 sticky bottom-0 z-10 -mx-1 px-1 py-3 bg-background/95 backdrop-blur border-t">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isSaving}
              className="px-3 py-2 md:px-4 h-10"
            >
              <X className="h-4 w-4 mr-1 md:mr-2" />
              <span>Cancel</span>
            </Button>
            <Button
              type="submit"
              disabled={isSaving}
              className="px-3 py-2 md:px-4 h-10"
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-1 md:mr-2 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 mr-1 md:mr-2" />
                  <span>Save {post ? "Changes" : "Post"}</span>
                </>
              )}
            </Button>
          </div>
        </form>
      </Form>
    </div>
  );
}
